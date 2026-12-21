"""Bridge to the designbridge / structurebridge compilers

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

from studio.dsl import detect_kind_from_source, strip_sentinels



# Optional integration with designbridge.py compiler/exporter if available
HAS_DESIGNBRIDGE = False


try:
    import designbridge as db_core
    HAS_DESIGNBRIDGE = True
except Exception:
    db_core = None

# The flora track: its own compiler for organic vegetation, wired the same
# way structurebridge is - a sibling, not a fork.
try:
    import florabridge as fb_core
    HAS_FLORABRIDGE = True
except Exception:
    fb_core = None
    HAS_FLORABRIDGE = False



class CompileResult:
    """The real compiler's verdict on one revision.

    verdicts separates the three judgement layers the READY gate needs:
      syntax   - did the document compile at all (status / errors)
      geometry - do the shapes actually connect, rest on the ground, and
                 stay inside the volume ("ok" / "warn" / "fail")
      visual   - review notes that need eyes, never a hard block
    A plan that compiles clean but fails geometry is NOT ready.

    (2026.12.19-4) THE ERROR-CLASS SPLIT. Every result now carries BOTH
    channels separately, because they answer different questions:
      system_errors  - the studio's own handling failed (splitter dropped
                       documents, cleaner ate legal lines, the compiler
                       crashed). OUR bug; reported even when the document
                       itself is clean.
      syntax_errors   - the document's grammar failed. The author's bug.
    `errors` stays the syntax count for every existing caller; the split
    lists are additive so no caller changes meaning.
    """

    __slots__ = ("kind", "doc", "status", "report", "errors", "warnings",
                 "bounds", "struct", "anim", "ok",
                 "verdicts",
                 "system_errors", "syntax_errors",
                 "system_warnings", "author_warnings")

    def __init__(self, kind, doc, status, report, errors, warnings, bounds, struct, anim,
                 verdicts=None):
        self.kind, self.doc = kind, doc
        self.status, self.report = status, report
        self.verdicts = verdicts or {"syntax": "PASS" if status == "PASS" else "FAIL",
                                     "geometry": "unchecked", "visual": "unchecked"}
        self.errors, self.warnings = errors, warnings
        self.bounds, self.struct, self.anim = bounds, struct, anim
        self.ok = status == "PASS"
        # (2026.12.19-4) filled by _attach_error_split; empty lists mean
        # "nothing went wrong on that channel", never "unknown".
        self.system_errors, self.syntax_errors = [], []
        self.system_warnings, self.author_warnings = [], []


def _attach_error_split(result: CompileResult) -> CompileResult:
    """Fill the two channels from the doc and stamp them into the report.

    One place, called on EVERY return path, so no track can accidentally
    ship single-channel again. The report gets a section appended only
    when that section's header is not already in it - several report
    builders print their own diagnostics inline, and a clean document
    must read clean (no section, no noise).
    """
    from studio import errors as errmod
    if result.doc is None:
        return result
    sys_rows, syn_rows, sys_warns, aut_warns = errmod.split_doc_diags(result.doc)
    result.system_errors = sys_rows
    result.syntax_errors = syn_rows
    result.system_warnings = sys_warns
    result.author_warnings = aut_warns
    text = (result.report or "")
    block = errmod.sections_text(result.doc).rstrip()
    if block:
        # Split the block into headed sections; append each section the
        # report does not already carry (by its header line).
        heads = ("SYSTEM ERRORS", "SYNTAX ERRORS", "SYSTEM NOTES", "AUTHOR NOTES")
        chunks, current = [], None
        for line_txt in block.split("\n"):
            hit = next((h for h in heads if line_txt.startswith(h)), None)
            if hit:
                if current:
                    chunks.append(current)
                current = [line_txt]
            elif current is not None:
                current.append(line_txt)
        if current:
            chunks.append(current)
        for ch in chunks:
            if ch[0] not in text:
                text = text.rstrip() + "\n\n" + "\n".join(ch).rstrip()
        result.report = text
    if sys_rows:
        result.verdicts["system"] = "FAIL"
    else:
        result.verdicts["system"] = "PASS"
    result.verdicts.setdefault("syntax", "PASS" if result.status == "PASS" else "FAIL")
    return result



def _diag_counts(doc) -> tuple[int, int]:
    """Count errors and warnings across both diagnostic shapes.

    The prop track carries Diag objects; the model and texture tracks carry
    plain (sev, line, msg, fix, code) tuples. Handle either.
    """
    errors = warnings = 0
    for d in getattr(doc, "diags", []) or []:
        sev = (d[0] if isinstance(d, tuple) else getattr(d, "sev", "")) or ""
        sev = str(sev).lower()
        if sev.startswith("err"):
            errors += 1
        elif sev.startswith("warn"):
            warnings += 1
    return errors, warnings



def _fmt_num(v) -> str:
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


try:
    import structurebridge as sb_core
except Exception:  # the Studio still runs without the structure track
    sb_core = None



def compile_source(dsl: str, style: dict = None, library: dict = None,
                   report: bool = True) -> CompileResult:
    """Compile a revision with designbridge and read the real facts back out.

    (2026.12.16-5) `library` is the workspace's bank vocabulary
    ({"fx": {...}, "sfx": {...}}) when the caller knows it - storage's
    compile doors pass it so a model's events may reference effects that
    live in bank assets, and the mesh payload can merge their numbers in.

    (2026.12.19-4) THE WRAPPER. Two rules, enforced here for every track
    at once:
      1. a compiler CRASH is a SYSTEM error, never a document error -
         the old shape dressed a studio traceback as "[ERROR] input:",
         which is precisely the class-mixing the operator rejected.
      2. every successful result passes through _attach_error_split, so
         the system/syntax channels exist on every track or none.

    (2026.12.21-1) `report=False` skips the human-readable report. The
    viewport doors (mesh_json, previews, slots) compile the SAME document
    over and over and never read result.report - the report builder is
    half the mesh-path bill (ascii views, stats x12, manifold x12 on a
    100ms prop). Every COMMIT door keeps report=True: the report is
    stored per revision there.
    """
    from studio import errors as errmod
    try:
        result = _compile_source_routed(dsl, style, library, want_report=report)
    except Exception as exc:                    # noqa: BLE001 - the honest
        # boundary: the studio broke, not the document.             # channel
        crash = errmod.crash_row(f"compile_source({detect_kind_from_source(strip_sentinels(dsl)) or '?'})",
                                 exc)
        doc = _CrashDoc(crash)
        report = ("STATUS: FAIL   1 system error(s)\n\n"
                   "SYSTEM ERRORS - the studio's own handling (our bug, not the document's)\n"
                   f"  [SYSTEM] {crash[2]}\n"
                   "          fix: report this with the source that triggered it\n")
        result = CompileResult("model", doc, "FAIL", report, 0, 0,
                               "-", "-", "static",
                               {"syntax": "PASS", "system": "FAIL",
                                "geometry": "unchecked", "visual": "unchecked"})
        result.system_errors = [crash]
        result.syntax_errors = []
        return result
    return _attach_error_split(result)


class _CrashDoc:
    """A doc-shaped placeholder for the crash path: carries the system
    rows where split_doc_diags expects them, so the UI and the reports
    read it like any other doc."""

    def __init__(self, crash_row):
        self.errors = []
        self.warnings = []
        self.system_errors = [crash_row]
        self.system_warnings = []


def _compile_source_routed(dsl: str, style: dict = None, library: dict = None,
                           want_report: bool = True) -> CompileResult:
    """The pre-2026.12.19-4 compile_source body, unchanged in behaviour.

    Routing only - the wrapper above owns the error-class contract.
    want_report=False short-circuits every track's report builder (the
    2026.12.21-1 mesh-path speedup); the compile facts - kind, doc,
    status, errors, warnings, bounds, struct, anim, verdicts - are
    identical either way."""
    if db_core is None:
        raise RuntimeError(
            "designbridge.py was not importable, so nothing can be compiled. "
            "Put designbridge.py next to studio_server.py and restart."
        )
    body = strip_sentinels(dsl)
    if not body.strip():
        raise ValueError("The revision is empty - there is no DSL to compile.")

    # The structure track is a separate compiler sitting beside designbridge,
    # not a fork of it: a document that declares itself a structure is routed
    # there and comes back wearing the same CompileResult the rest of the
    # Studio already understands.
    if detect_kind_from_source(body) == "flora":
        if fb_core is None:
            raise RuntimeError(
                "This is a flora document, but florabridge.py was not "
                "importable. Put it next to designbridge.py and restart.")
        doc = fb_core.parse(body)
        # (2026.12.21-1) BUILD BEFORE VALIDATE. florabridge's build() is
        # what populates each part's sampled points, and validate() reads
        # THOSE points - the old order validated a parsed-but-unbuilt doc,
        # so EVERY flora document - a hundred-part tree included - was
        # refused as "no geometry was built - nothing to validate" with
        # zero syntax errors: the revision stored FAIL, and the mesh door
        # (which honestly refuses geometry tracks that did not compile)
        # showed nothing on the stage. The CLI never had this bug because
        # report() builds internally first; compile_source hit it on both
        # report paths - report=False had never built at all, and
        # report=True validated the built geometry but ran validate
        # BEFORE its own build call anyway, relying on report()'s side
        # effect. Build once, here, in order.
        tris = fb_core.build(doc)
        report = fb_core.report(doc) if want_report else ""
        errors = len(doc.errors)
        issues, _comps = fb_core.validate(doc)
        geo_fail = [i for i in issues if i[0] == "error"]
        geo_warn = [i for i in issues if i[0] == "warn"]
        verdicts = {
            "syntax": "PASS" if errors == 0 else "FAIL",
            "geometry": "FAIL" if geo_fail else ("WARN" if geo_warn else "PASS"),
            "visual": "review" if tris else "no geometry",
            "geometry_reasons": [m for _s, m, _f in geo_fail][:6],
        }
        blocked = errors > 0 or bool(geo_fail)
        sx, sy, sz = doc.size
        n_parts = len(doc.parts)
        return CompileResult(
            "flora", doc, "PASS" if not blocked else "FAIL", report,
            errors, len(doc.warnings) + len(geo_warn),
            f"{sx}x{sy}x{sz}px = {sx / 16:.2f}x{sy / 16:.2f}x{sz / 16:.2f} m",
            f"{n_parts}P / {len(tris)}T",
            f"{len(doc.materials)} materials", verdicts)

    if detect_kind_from_source(body) == "sfx":
        # THE SFX TRACK: a sound bank as the asset itself - the same sfx
        # statements the model track knows, standing alone. It compiles
        # like any other document, previews its cues in the viewport door,
        # and exports real WAV files through the same renderer.
        #
        # (2026.12.19-4) THE V2 GRAMMAR: a bank carrying v2 statements
        # (cue/track/layer-with-osc...) parses through studio.vfx2, which
        # ALSO runs the v1 statements unchanged - additive, one report,
        # one set of channels, and the audio analysis (voices, LUFS-ish,
        # centroid, clipping, layer offsets) rides the compile.
        from studio.vfx2 import has_v2_statements
        if has_v2_statements(body):
            from studio.vfx2 import parse_bank_v2, analyze_bank, v2_report, bank_seconds_v2
            doc = parse_bank_v2(body, "sfx")
            analyze_bank(doc)
            report = v2_report(doc) if want_report else ""
            errors = len(doc.errors)
            warnings = len(doc.warnings)
            verdicts = {
                "syntax": "PASS" if errors == 0 else "FAIL",
                "geometry": "n/a (sound)",
                "visual": "listen" if (doc.cues or doc.sfx) else "no cues",
            }
            return CompileResult(
                "sfx", doc, "PASS" if errors == 0 else "FAIL", report,
                errors, warnings,
                f"{bank_seconds_v2(doc)} s of sound",
                f"{len(doc.cues)} cue(s) v2 + {len(doc.sfx)} v1",
                f"{len(doc.cues) + len(doc.sfx)} cue(s)", verdicts)
        from studio.soundbank import parse_soundbank, soundbank_report, bank_seconds
        doc = parse_soundbank(body)
        report = soundbank_report(doc) if want_report else ""
        errors = len(doc.errors)
        warnings = len(doc.warnings)
        verdicts = {
            "syntax": "PASS" if errors == 0 else "FAIL",
            "geometry": "n/a (sound)",
            "visual": "listen" if doc.sfx else "no cues",
        }
        return CompileResult(
            "sfx", doc, "PASS" if errors == 0 else "FAIL", report,
            errors, warnings,
            f"{bank_seconds(doc)} s of sound", f"{len(doc.sfx)} cue(s)",
            f"{len(doc.sfx)} cue(s)", verdicts)

    if detect_kind_from_source(body) == "vfx":
        # THE VFX TRACK (2026.12.6-2): a visual effects bank as the asset
        # itself - the same fx statements the model track knows, standing
        # alone. It compiles like any other document, previews its effects
        # live on the card and the stage, and exports engine-readable JSON
        # through the same resolver the events fire from.
        #
        # (2026.12.19-4) THE V2 GRAMMAR: a bank carrying v2 statements
        # (effect/track/emit...) parses through studio.vfx2 with the full
        # static analysis: predictedPeak/Quads/Lights vs budget= (over
        # budget is an ERROR), the three-beat envelope with reads-light
        # flags, deterministic filmstrips under seed=, and v1 statements
        # in the same bank still parsing through the v1 parser.
        from studio.vfx2 import has_v2_statements
        if has_v2_statements(body):
            from studio.vfx2 import parse_bank_v2, analyze_bank, v2_report, bank_seconds_v2
            doc = parse_bank_v2(body, "vfx")
            analyze_bank(doc)
            report = v2_report(doc) if want_report else ""
            errors = len(doc.errors)
            warnings = len(doc.warnings)
            verdicts = {
                "syntax": "PASS" if errors == 0 else "FAIL",
                "geometry": "n/a (particles)",
                "visual": "preview" if (doc.effects or doc.fx) else "no effects",
            }
            return CompileResult(
                "vfx", doc, "PASS" if errors == 0 else "FAIL", report,
                errors, warnings,
                f"{bank_seconds_v2(doc)} s of effects",
                f"{len(doc.effects)} fx v2 + {len(doc.fx)} v1",
                f"{len(doc.effects) + len(doc.fx)} fx", verdicts)
        from studio.vfxbank import parse_vfxbank, vfxbank_report, bank_seconds
        doc = parse_vfxbank(body)
        report = vfxbank_report(doc) if want_report else ""
        errors = len(doc.errors)
        warnings = len(doc.warnings)
        verdicts = {
            "syntax": "PASS" if errors == 0 else "FAIL",
            "geometry": "n/a (particles)",
            "visual": "preview" if doc.fx else "no effects",
        }
        return CompileResult(
            "vfx", doc, "PASS" if errors == 0 else "FAIL", report,
            errors, warnings,
            f"{bank_seconds(doc)} s of effects", f"{len(doc.fx)} fx",
            f"{len(doc.fx)} fx", verdicts)

    if detect_kind_from_source(body) == "structure":
        if sb_core is None:
            raise RuntimeError(
                "This is a structure document, but structurebridge.py was not "
                "importable. Put it next to studio_server.py and restart.")
        doc = sb_core.parse(body)
        allowed = (style or {}).get("forms") if isinstance(style, dict) else None
        report = sb_core.report(doc, allowed) if want_report else ""
        checks = sb_core.validate(doc, allowed)
        # Syntax and geometry are counted SEPARATELY now: parse diagnostics
        # are syntax; the validate() checks are geometry. A document that
        # parses but floats still fails the compile, with the reason in
        # verdicts["geometry_reasons"] instead of looking like bad grammar.
        errors = len(doc.errors) + len([c for c in checks if c[0] == "error"])
        warnings = len([d for d in doc.diags if d[0] == "warn"]) \
            + len([c for c in checks if c[0] == "warn"])
        sx, sy, sz = doc.size
        forms = len({c.form for c in doc.cells.values()})
        geo, geo_reasons = sb_core.geometry_verdict(doc)
        syntax_errors = len(doc.errors)
        verdicts = {
            "syntax": "PASS" if syntax_errors == 0 else "FAIL",
            "geometry": geo,
            "visual": "review" if warnings else "ok",
            "geometry_reasons": geo_reasons[:6],
        }
        # A geometry FAIL blocks READY exactly like a syntax error: the
        # compile status stays PASS only when the shapes exist as drawn.
        blocked = errors > 0 or geo == "fail"
        return CompileResult(
            "structure", doc, "PASS" if blocked == False else "FAIL", report,
            errors, warnings, f"{sx}x{sy}x{sz} cells",
            f"{len(doc.cells)}C / {forms}F",
            f"{len(doc.materials)} materials", verdicts)

    kind, doc = db_core.compile_any(body, library=library)
    report = db_core.report_any(kind, doc) if want_report else ""
    errors, warnings = _diag_counts(doc)
    status = "PASS" if errors == 0 else "FAIL"

    bounds, struct, anim = "-", "-", "static"

    if kind == "model":
        bones = doc.bones.values() if isinstance(doc.bones, dict) else (doc.bones or [])
        bones = list(bones)
        nbox = sum(len(getattr(b, "boxes", []) or []) for b in bones)
        anims = doc.anims if isinstance(doc.anims, dict) else {}
        try:
            lo, hi = db_core.bbox(doc)
            bounds = "x".join(_fmt_num(round(hi[i] - lo[i], 2)) for i in range(3)) + " px"
        except Exception:
            bounds = "-"
        struct = f"{len(bones)}B / {nbox}BX"
        anim = next(iter(anims), "static") if anims else "static"
        # The commit rail shows the motion at a glance: clips, events, fx.
        nevents = sum(len(getattr(a, "events", []) or []) for a in anims.values())
        nfx = len(getattr(doc, "fx", None) or {})
        if anims:
            anim = f"{len(anims)} clip(s)"
            if nevents:
                anim += f", {nevents} event(s)"
            if nfx:
                anim += f", {nfx} fx"

    elif kind == "prop":
        try:
            st = db_core.stats(doc)
            bb = st.get("bbox") or []
            unit = st.get("units") or ""
            if len(bb) == 3:
                bounds = "x".join(_fmt_num(round(v, 2)) for v in bb) + (f" {unit}" if unit else "")
            struct = f"{st.get('parts', 0)}P / {st.get('triangles', 0)}T"
            anim = "watertight" if st.get("watertight") else "open"
        except Exception:
            struct = f"{len(getattr(doc, 'parts', []) or [])}P"

    else:  # texture
        size = getattr(doc, "size", 0)
        bounds = f"{size}x{size} px"
        struct = f"{len(getattr(doc, 'layers', []) or [])} layers"
        anim = "tile"

    return CompileResult(kind, doc, status, report, errors, warnings, bounds, struct, anim)



def export_artifacts(result: CompileResult, outdir: Path, slug: str) -> list:
    """Write every real export format for this kind. Returns the files written."""
    outdir.mkdir(parents=True, exist_ok=True)
    before = {p.name for p in outdir.iterdir() if p.is_file()}
    if result.kind == "structure":
        if sb_core is not None:
            sb_core.export_json(result.doc, str(outdir / f"{slug}.structure.json"))
            sb_core.preview_png(result.doc, str(outdir / f"{slug}_preview.png"))
            sb_core.contact_sheet(result.doc, str(outdir / f"{slug}_sheet.png"))
            # (2026.12.21-1) THE STRUCTURE MESH EXPORTS, AT LAST. The scope
            # format list has promised glb/obj/stl for the structure track
            # since the settings round - but this branch only ever wrote
            # the JSON and the PNGs, so every one of those exports was a
            # promise with no file behind it. structurebridge.colored_tris
            # is the same triangle list its own preview renders; the
            # generic writers take it as-is, and the new common formats
            # (PLY/DAE/USDZ) ride along for every geometry track.
            try:
                stris = [t + (rgba,) for t, rgba in sb_core.colored_tris(result.doc)]
            except Exception:
                stris = []
            if stris:
                db_core.write_tris_glb(stris, str(outdir / f"{slug}.glb"), slug)
                db_core.write_tris_stl(stris, str(outdir / f"{slug}.stl"), slug)
                db_core.write_tris_obj(stris, str(outdir / f"{slug}.obj"), slug)
                db_core.write_tris_ply(stris, str(outdir / f"{slug}.ply"), slug)
                db_core.write_tris_dae(stris, str(outdir / f"{slug}.dae"), slug)
                db_core.write_tris_usdz(stris, str(outdir / f"{slug}.usdz"), slug)
    else:
        db_core.export_any(result.kind, result.doc, str(outdir), slug)
    return sorted(
        p.name for p in outdir.iterdir()
        if p.is_file() and (p.name not in before or p.name.startswith(slug))
    )



def fix_glb_child_pivots(data: bytes) -> bytes:
    """LEGACY (round 4): no longer applied anywhere - rollback asset only.

    History: designbridge's export_glb used to write each bone's pivot
    verbatim as its glTF node translation while vertices were pivot-relative,
    so every nested bone came out displaced by its parent's pivot in any glTF
    consumer that composes transforms per spec. Rather than edit the
    exporter, this fixer rewrote child translations to
    translation - parent_translation on the studio download doors only
    (studio/storage/exports.py). That created the round-2 D1 divergence: the
    same source bytes exported to two different GLBs depending on the door.

    Round 4 fixed the single producer instead: export_glb now writes child
    translations as pivot - parent_pivot directly, and this function is
    intentionally NOT called anymore. It must stay retired, because it cannot
    tell absolute from relative translations from the bytes alone (the GLB
    carries no pivots) and running it on today's producer output would
    DOUBLE-correct any bone whose parent pivot is non-zero - e.g. Fixture B's
    head would go [0,20,0] -> [0,18,0].

    Kept verbatim so a rollback to pre-round-4 behavior is a one-line revert;
    if it is ever re-enabled, re-enable the exports.py call with it (and only
    for bytes produced by the old exporter).
    """
    try:
        if data[:4] != b"glTF":
            return data
        json_len = struct.unpack("<I", data[12:16])[0]
        head, body = data[:20], data[20:]
        doc = json.loads(body[:json_len].decode("utf-8"))
        nodes = doc.get("nodes") or []
        if not nodes:
            return data

        original = [list(n.get("translation") or [0.0, 0.0, 0.0]) for n in nodes]
        changed = False

        def walk(i, parent_world):
            nonlocal changed
            mine = original[i]
            rel = [mine[k] - parent_world[k] for k in range(3)]
            if any(abs(rel[k] - mine[k]) > 1e-9 for k in range(3)):
                nodes[i]["translation"] = rel
                changed = True
            for c in nodes[i].get("children") or []:
                walk(c, mine)

        for scene in doc.get("scenes") or []:
            for root in scene.get("nodes") or []:
                walk(root, [0.0, 0.0, 0.0])
        if not changed:
            return data

        new_json = json.dumps(doc, separators=(",", ":")).encode("utf-8")
        new_json += b" " * ((4 - len(new_json) % 4) % 4)
        rest = body[json_len:]
        out = bytearray()
        out += b"glTF" + struct.pack("<II", 2, 12 + 8 + len(new_json) + len(rest))
        out += struct.pack("<II", len(new_json), 0x4E4F534A) + new_json
        out += rest
        return bytes(out)
    except Exception:
        # A fix that cannot be applied must never cost the user their export.
        return data
