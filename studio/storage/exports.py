"""StudioStorage: exports, zips, mesh json, LLM relay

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

from studio.blockshape import shape_json
from studio.compile_bridge import compile_source, db_core, export_artifacts, fix_glb_child_pivots
from studio.dsl import detect_kind_from_source
from studio.payload import _slot_payload, mesh_payload


class ExportMixin:
    """Exports, zips, mesh json, LLM relay."""




    def zip_name(self, project_ids: list, fmt: str, scope: str = "head",
                 override: str = "") -> str:
        """A download whose name says what is inside it.

        `designbridge_selection_glb.zip` told you nothing and the browser
        turned the second one into `...(1).zip`. The name now carries where
        the assets came from, how many, which revisions and when, so a
        downloads folder stays legible and two exports never collide.
        """
        def slug(t):
            out = "".join(ch if (ch.isalnum() or ch in "-_") else "-" for ch in str(t))
            while "--" in out:
                out = out.replace("--", "-")
            return out.strip("-_")[:48]

        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        if override:
            return f"{slug(override)}_{stamp}.zip"

        allp = self.get_bootstrap_state()["projects"]
        rows = [allp[p] for p in project_ids if p in allp]
        folders = {(r.get("folder") or "") for r in rows}
        where = slug(folders.pop().replace("/", "-")) if len(folders) == 1 else ""

        if len(rows) == 1:
            what = slug(rows[0].get("name") or project_ids[0])
        else:
            what = f"{len(rows) or len(project_ids)}-assets"

        bits = [b for b in (where, what, scope, fmt, stamp) if b]
        return "_".join(bits) + ".zip"



    def build_bulk_zip(self, project_ids: list, fmt: str, scope: str = "head",
                       commit_ids: list = None, name: str = "") -> tuple:
        """One zip holding whichever revisions of the selection were asked for.

        Exporting eleven assets one click at a time is not a workflow, so the
        selection exports as a set. `scope` decides how much of each asset's
        history comes along, because both answers are right at different times:
        the latest revision is what goes into the game, and the whole history is
        what you hand to someone else or keep as a backup.

          head      the current head of each asset (the default)
          all       every revision of each asset, each in its own folder
          picked    only the revisions named in commit_ids

        An asset whose revision does not compile is skipped and named in
        MANIFEST.txt rather than silently dropped.
        """
        import io
        import zipfile

        fmt = (fmt or "obj").lower()
        scope = (scope or "head").lower()
        if scope not in ("head", "all", "picked"):
            scope = "head"
        picked = {str(x) for x in (commit_ids or [])}
        buf = io.BytesIO()
        written, skipped = [], []
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for pid in project_ids:
                try:
                    with self._connect() as conn:
                        p = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
                        if not p:
                            skipped.append(f"{pid} - no such asset")
                            continue
                        if scope == "all":
                            rows = conn.execute(
                                "SELECT * FROM commits WHERE project_id=? ORDER BY seq", (pid,)).fetchall()
                        elif scope == "picked":
                            rows = [r for r in conn.execute(
                                "SELECT * FROM commits WHERE project_id=? ORDER BY seq", (pid,)).fetchall()
                                if r["id"] in picked]
                        else:
                            rows = [r for r in [conn.execute(
                                "SELECT * FROM commits WHERE id=?", (p["head_commit_id"],)).fetchone()] if r]
                    if not rows:
                        skipped.append(f"{pid} - no revisions matched the version scope")
                        continue
                    many = len(rows) > 1
                    for c in rows:
                        if c["status"] != "PASS":
                            skipped.append(f"{pid} {c['tag']} - does not compile")
                            continue
                        # A mixed selection has no single right format: a texture
                        # has no .obj and a model has no .png. NATIVE gives every
                        # asset the format its own kind actually exports, so one
                        # click works on a folder holding all three tracks.
                        want = fmt
                        if fmt in ("native", "auto"):
                            k = detect_kind_from_source(c["dsl"] or "")
                            want = "png" if k == "texture" else "obj"
                        data, _ctype, fname = self.build_export_bytes(pid, c["id"], want)
                        inner = f"{pid}/{c['tag']}/{fname}" if many else f"{pid}/{fname}"
                        zf.writestr(inner, data)
                        written.append(f"{pid} - {fname} ({c['tag']})")
                        # The texture bindings travel with the geometry.
                        side = self.materials_sidecar(pid)
                        if side:
                            zf.writestr(f"{pid}/materials.json", side)
                except Exception as exc:
                    skipped.append(f"{pid} - {exc}")
            manifest = ["DESIGNBRIDGE STUDIO - BULK EXPORT",
                        f"format: {fmt}   versions: {scope}",
                        f"written: {len(written)}   skipped: {len(skipped)}",
                        ""]
            manifest += ["EXPORTED"] + [f"  {w}" for w in written] if written else ["EXPORTED", "  (none)"]
            if skipped:
                manifest += ["", "SKIPPED"] + [f"  {s}" for s in skipped]
            zf.writestr("MANIFEST.txt", "\n".join(manifest) + "\n")
        return (buf.getvalue(), "application/zip",
                self.zip_name(project_ids, fmt, scope, name))



    def get_thumbnail_bytes(self, project_id: str, commit_id: str) -> bytes | None:
        return f.read_bytes() if (f := self.projects_dir / project_id / "commits" / commit_id / "thumb.png").exists() else None

    _thumb_locks: dict = {}

    def thumbnail_bytes(self, project_id: str, commit_id: str) -> bytes | None:
        """thumb.png if it exists; otherwise render it once and keep it.

        The viewport thumbnail used to be rendered eagerly on every compile,
        which cost ~400 ms per revision even when nobody ever looked at the
        tree card. Now it is made the first time a card actually asks for it
        - the tree fires one request per visible asset and the threading
        server renders them in parallel - and every later ask is a file read.
        """
        got = self.get_thumbnail_bytes(project_id, commit_id)
        if got is not None:
            return got
        key = (project_id, commit_id)
        lock = self._thumb_locks.setdefault(key, __import__("threading").Lock())
        with lock:
            got = self.get_thumbnail_bytes(project_id, commit_id)
            if got is not None:          # another thread won the race
                return got
            try:
                commit = self._commit_row(project_id, commit_id)
                result = compile_source(commit["dsl"] or "")
                if not result.ok:
                    return None
                cdir = self.projects_dir / project_id / "commits" / commit_id
                cdir.mkdir(parents=True, exist_ok=True)
                tmp = cdir / "thumb.render.png"
                out = cdir / "thumb.png"
                db_core.preview_any(result.kind, result.doc, str(tmp))
                if tmp.exists():
                    tmp.replace(out)
                    return out.read_bytes()
            except Exception:
                return None
            finally:
                self._thumb_locks.pop(key, None)
        return None



    MIME = {
        "glb": "model/gltf-binary",
        "obj": "text/plain; charset=utf-8",
        "stl": "model/stl",
        "png": "image/png",
        "json": "application/json",
        "cues": "application/json",
        "svg": "image/svg+xml",
        "db": "text/plain; charset=utf-8",
    }



    def _commit_row(self, project_id: str, commit_id: str) -> dict:
        with self._connect() as conn:
            c = conn.execute(
                "SELECT * FROM commits WHERE project_id=? AND id=?", (project_id, commit_id)
            ).fetchone()
        if not c:
            raise ValueError("Commit not found")
        return dict(c)



    def real_exports(self, project_id: str, commit: dict) -> dict:
        """Build this revision's real exports and return {suffix: (name, bytes)}.

        Compiled fresh from the stored source every time, so the download can
        never drift from what the report says. Which formats exist depends on
        the kind: a texture has no .glb, a prop has no .boxmodel.json.
        """
        result = compile_source(commit["dsl"])
        if not result.ok:
            raise ValueError(
                "This revision does not compile, so there is no asset to export. "
                "Open the REPORT tab, fix the errors, and compile again."
            )
        slug = self._slug_for(project_id, commit)
        cdir = self.projects_dir / project_id / "commits" / commit["id"] / "exports"
        if cdir.exists():
            shutil.rmtree(cdir, ignore_errors=True)
        export_artifacts(result, cdir, slug)
        out = {}
        for p in sorted(cdir.iterdir()):
            if not p.is_file():
                continue
            blob = p.read_bytes()
            # Every nested rig exports with its children displaced; repaired
            # here on the way out so a download is correct in Blender and in
            # the engine alike. See fix_glb_child_pivots.
            if p.suffix.lower() == ".glb":
                blob = fix_glb_child_pivots(blob)
            out[p.name] = blob
        return out



    def build_sfx_zip(self, project_id: str, commit_id: str) -> tuple[bytes, str]:
        """The authored sound bank, GENERATED: every `sfx` cue of the
        revision rendered to a real WAV file, plus a manifest with the
        resolved definitions. The renderer mirrors the viewport synth
        (studio/sfxgen.py), so what previewed in the browser is, sample
        for sample, what the engine downloads."""
        from studio.sfxgen import safe_cue_name, sfx_wav_bytes, sfx_wav_duration

        commit = self._commit_row(project_id, commit_id)
        result = compile_source(commit["dsl"])
        if getattr(result, "errors", None):
            raise ValueError("This revision does not compile, so it has no bank.")
        # compile_source wraps the real document: the sfx dict lives on the
        # inner model doc (.doc), keyed by cue name.
        defs = (getattr(result, "doc", None) and getattr(result.doc, "sfx", None)) or {}
        if not defs:
            raise ValueError(
                "This revision has no sound yet - no `sfx` statements to "
                "generate from. Add one first, e.g. "
                "`sfx slam boom dur=0.5 noise=0.6`.")
        base = self._slug_for(project_id, commit)
        buf = io.BytesIO()
        manifest = {}
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for name in sorted(defs):
                resolved = db_core.sfx_resolved(defs[name])
                wav = sfx_wav_bytes(resolved, name)
                fname = safe_cue_name(name) + ".wav"
                zf.writestr(f"{base}_sfx/{fname}", wav)
                manifest[name] = {
                    "file": fname,
                    "voice": resolved.get("voice"),
                    "dur_rendered": sfx_wav_duration(resolved),
                    "def": resolved,
                }
            zf.writestr(f"{base}_sfx/sfx.json", json.dumps(
                {"units": "seconds", "sampleRate": 44100,
                 "bank": base, "cues": manifest}, indent=2))
        return buf.getvalue(), f"{base}_sfx_bank.zip"

    def build_export_bytes(self, project_id: str, commit_id: str, fmt: str) -> tuple[bytes, str, str]:
        commit = self._commit_row(project_id, commit_id)
        fmt = (fmt or "").lower()
        base = self._slug_for(project_id, commit)

        if fmt == "dsl":
            return commit["dsl"].encode("utf-8"), "text/plain; charset=utf-8", f"{base}.db"
        if fmt == "report":
            return commit["report"].encode("utf-8"), "text/plain; charset=utf-8", f"{base}_report.txt"

        # SFX GENERATION: fmt "sfx" (or its alias "wav") renders the sound
        # bank - every authored cue as a real .wav - instead of geometry.
        # Early, and additive: no existing export path changes at all.
        if fmt in ("sfx", "wav"):
            data, fname = self.build_sfx_zip(project_id, commit_id)
            return data, "application/zip", fname

        files = self.real_exports(project_id, commit)

        if fmt == "zip":
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr(f"{base}/source.db", commit["dsl"])
                zf.writestr(f"{base}/report.txt", commit["report"])
                zf.writestr(f"{base}/commit.json", json.dumps(commit, indent=2))
                side = self.materials_sidecar(project_id)
                if side:
                    zf.writestr(f"{base}/materials.json", side)
                if (self.get_meta(project_id, "block_shape") or {}).get("on"):
                    zf.writestr(f"{base}/shape.json", shape_json(
                        self._project_index().get(project_id, {}).get("name", project_id),
                        commit.get("dsl") or "",
                        self.resolved_slot_bindings(project_id)))
                for name, blob in files.items():
                    zf.writestr(f"{base}/{name}", blob)
                thumb = self.get_thumbnail_bytes(project_id, commit_id)
                if thumb:
                    zf.writestr(f"{base}/viewport.png", thumb)
            return buf.getvalue(), "application/zip", f"{base}_bundle.zip"

        # Pick the file whose extension the caller asked for. "json" prefers the
        # engine-native export (boxmodel/recipe) over the preview metadata;
        # "cues" is the event cue sheet the audio/gameplay side wires up.
        wanted = [n for n in files if n.lower().endswith("." + fmt)]
        if fmt == "json":
            wanted.sort(key=lambda n: ("boxmodel" not in n and "recipe" not in n, n))
        if fmt == "cues":
            wanted = [n for n in files if n.endswith("_cues.json")]
            if not wanted:
                raise ValueError(
                    "This revision has no events, so there is no cue sheet. "
                    "Add event lines to its clips first (hit, sfx, fx, camera...)."
                )
        if not wanted:
            have = ", ".join(sorted(files)) or "none"
            raise ValueError(
                f"This {compile_source(commit['dsl']).kind} revision has no .{fmt} export. "
                f"Available: {have}"
            )
        name = wanted[0]
        return files[name], self.MIME.get(fmt, "application/octet-stream"), name



    def mesh_json(self, project_id: str, commit_id: str) -> dict:
        """Real triangles for the viewport, or an honest reason there are none."""
        commit = self._commit_row(project_id, commit_id)
        if not (commit["dsl"] or "").strip():
            return {"ok": False, "error": "This revision has no source yet.", "kind": "none"}
        try:
            result = compile_source(commit["dsl"])
        except Exception as exc:
            return {"ok": False, "error": str(exc), "kind": "none"}
        if not result.ok:
            return {
                "ok": False,
                "kind": result.kind,
                "error": f"{result.errors} compile error(s) - nothing to display.",
            }
        if result.kind == "texture":
            return {"ok": True, "kind": "texture", "triangles": 0,
                    "size": getattr(result.doc, "size", 0),
                    "preview": f"/api/preview/{project_id}/{commit_id}"}
        if result.kind == "sfx":
            # A bank is heard, not seen: the cues ride the mesh payload and
            # the viewport door plays them (same synth the WAV export uses).
            from designbridge import sfx_resolved
            from studio.sfxgen import sfx_wav_duration
            cues = []
            for nm, d in (getattr(result.doc, "sfx", None) or {}).items():
                r = sfx_resolved(d)
                cues.append({"name": nm, "voice": r.get("voice"),
                             "def": r, "seconds": sfx_wav_duration(r)})
            cues.sort(key=lambda c: c["name"])
            return {"ok": True, "kind": "sfx", "triangles": 0,
                    "cues": cues,
                    "notes": list(getattr(result.doc, "notes", []) or []),
                    "bank": getattr(result.doc, "name", "") or ""}
        out = mesh_payload(result)
        out.update(_slot_payload(self, project_id, result.kind))
        # A structure declares its textures in the document itself, so resolve
        # each one to a real asset: the UI must be able to say "this material
        # names a texture that does not exist" rather than quietly painting it.
        if result.kind == "structure":
            known = {t["name"]: t for t in self.list_textures()}
            for g in out.get("groups", []):
                nm = g.get("texture") or ""
                if not nm:
                    g["texState"] = "none"
                    continue
                t = known.get(nm)
                if not t:
                    g["texState"] = "missing"
                    continue
                g["texState"] = "ok"
                g["texUrl"] = t.get("url") or f"/api/preview/{t['id']}/{t['head']}"
                g["texAsset"] = t["id"]
                g["texTarget"] = t.get("target") or "block"
                g["texSource"] = t.get("source") or "authored"
        return out



    def preview_png(self, project_id: str, commit_id: str) -> bytes | None:
        """designbridge's own rendered preview for this revision, cached.

        The render used to run again on every request, so a texture's tree
        card re-rasterised its preview each time the list redrew. The file is
        deterministic for a given revision, so it is rendered once and read
        thereafter."""
        commit = self._commit_row(project_id, commit_id)
        try:
            cdir = self.projects_dir / project_id / "commits" / commit["id"] / "preview"
            f = cdir / "preview.png"
            if f.exists():
                return f.read_bytes()
            result = compile_source(commit["dsl"])
            if not result.ok:
                return None
            cdir.mkdir(parents=True, exist_ok=True)
            db_core.preview_any(result.kind, result.doc, str(f))
            return f.read_bytes() if f.exists() else None
        except Exception:
            return None



    def build_repo_zip(self, project_id: str) -> tuple[bytes, str, str]:
        boot = self.get_bootstrap_state()
        proj = boot["projects"].get(project_id)
        if not proj:
            raise ValueError("Project not found")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{project_id}/manifest.json", json.dumps(proj, indent=2))
            zf.writestr(f"{project_id}/chat_history.json", json.dumps(proj.get("chatHistory", []), indent=2))
            for cm in proj["commits"]:
                cbase = f"{project_id}/commits/{cm['tag']}_{cm['id']}"
                zf.writestr(f"{cbase}/source.db", cm["dsl"])
                zf.writestr(f"{cbase}/report.txt", cm["report"])
                # Real exports per revision. A revision that never compiled
                # contributes a note instead of a fabricated mesh.
                try:
                    for name, blob in self.real_exports(project_id, cm).items():
                        zf.writestr(f"{cbase}/{name}", blob)
                except Exception as exc:
                    zf.writestr(f"{cbase}/NO_EXPORT.txt", f"{exc}\n")
                thumb = self.get_thumbnail_bytes(project_id, cm["id"])
                if thumb:
                    zf.writestr(f"{cbase}/viewport.png", thumb)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        safe = "".join(ch if (ch.isalnum() or ch in "-_") else "-"
                       for ch in str(proj.get("name") or project_id))
        return (buf.getvalue(), "application/zip",
                f"{safe.strip('-')}_full-repo_{stamp}.zip")



    # ------------------------------------------------------------------
    # OPTIONAL DIRECT LLM RELAY (OpenAI-Compatible / Ollama / Gemini)
    # ------------------------------------------------------------------
    def run_direct_llm(self, prompt_text: str) -> dict:
        settings = self.get_settings()
        provider = (settings.get("llmProvider") or "ollama").lower()
        endpoint = (settings.get("llmEndpoint") or "").strip()
        model = (settings.get("llmModel") or "").strip()
        api_key = (settings.get("llmApiKey") or "").strip()

        if not endpoint:
            raise ValueError("LLM endpoint URL is not configured in Studio Settings.")

        headers = {"Content-Type": "application/json"}
        if provider == "gemini":
            url = endpoint
            if "{model}" in url:
                url = url.replace("{model}", model or "gemini-2.5-flash")
            if api_key and "key=" not in url:
                sep = "&" if "?" in url else "?"
                url = f"{url}{sep}key={api_key}"
            body = json.dumps({"contents": [{"parts": [{"text": prompt_text}]}]}).encode("utf-8")
        else:
            url = endpoint
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            body = json.dumps({
                "model": model or "gpt-4o-mini",
                "messages": [
                    {"role": "system", "content": "You are a precision CAD DSL generator. Return valid <<<DESIGN ...>>> blocks."},
                    {"role": "user", "content": prompt_text},
                ],
                "temperature": 0.35,
            }).encode("utf-8")

        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")[:400]
            raise ValueError(f"LLM HTTP {exc.code}: {err_body}")
        except Exception as exc:
            raise ValueError(f"LLM connection failed: {exc}")

        if provider == "gemini":
            try:
                text = data["candidates"][0]["content"]["parts"][0]["text"]
            except Exception:
                text = json.dumps(data)
        else:
            try:
                text = data["choices"][0]["message"]["content"]
            except Exception:
                text = data.get("response") or json.dumps(data)

        return {"ok": True, "rawAiResponse": text}
