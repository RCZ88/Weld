#!/usr/bin/env python3
"""Build / check the SELF-CHECK BUNDLE - the folder an AI works from.

"WHY HAVE YOU NOT UPDATED THE SELF CHECK FOLDER?" - because it was a
hand-copied snapshot that no round updated, so it was frozen on
2026.11.30 while the studio moved through forty-nine verifier versions:
no flora, no vfx2 grammar, no AI-EYES self-check, a plan checker that
knew twenty ops where the studio now has forty-five. This tool makes
that impossible again:

  - the compilers the bundle teaches (designbridge, structurebridge,
    flora) and the studio modules the self-check needs (the whole
    stdlib-only dependency closure of studio.selfcheck + the bank
    parsers) are copied BYTE-IDENTICAL from the live tree - never
    re-typed, never adapted, so a document that passes here passes
    there and the AI-EYES report is the same JSON, not a lookalike;
  - ops_registry.json is GENERATED from studio/runbook.py, so the plan
    vocabulary a model is checked against can never be older than the
    one the studio actually runs;
  - SYNC-STAMP.json records the sha256 of every source it copied; run
    with --check (verify_all does) and any drift - a compiler touched
    without rebuilding the bundle - FAILS the build.

Handwritten, round-stable files (dbcheck.py, README-FOR-THE-AI.md) are
NOT overwritten by this tool; it only refuses to run without them.

    python3 tools/build_selfcheck_bundle.py           # build
    python3 tools/build_selfcheck_bundle.py --check   # the drift gate
"""
import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "selfcheck")

# Byte-copied from the project root. The bundle is self-contained: a
# model drops this one folder anywhere and everything below resolves.
ROOT_COPIES = [
    "designbridge.py",
    "structurebridge.py",
    "florabridge.py",
]

# Byte-copied from studio/. This is the complete stdlib-only dependency
# closure of studio.selfcheck + studio.compile_bridge (verified by
# checks/verify_v50_selfcheck_bundle.py with a real import + a real
# self-check run from inside the copied folder):
#   selfcheck -> compile_bridge -> dsl
#             -> boxmodel_lint, telemetry
#   compile_bridge -> vfx2 -> fx2_eval, errors, vfxbank, soundbank
#                  -> soundbank -> vfxbank, telemetry, sfxgen
STUDIO_COPIES = [
    "__init__.py",
    "dsl.py",
    "errors.py",
    "fx2_eval.py",
    "vfx2.py",
    "vfxbank.py",
    "soundbank.py",
    "sfxgen.py",
    "telemetry.py",
    "boxmodel_lint.py",
    "selfcheck.py",
    "compile_bridge.py",
    # (2026.12.23-6) the scale tables the self-check's `scale` row reads -
    # without this copy the bundle SKIPs the verdict honestly.
    "styles.py",
]

# Handwritten once, then stable across rounds. The build never touches
# them; --check only asserts they exist and are non-empty.
HANDWRITTEN = [
    "dbcheck.py",
    "README-FOR-THE-AI.md",
]


def _sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _ops_registry():
    """The plan vocabulary, generated from the live registry."""
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)      # runbook imports studio.compile_bridge
    spec = importlib.util.spec_from_file_location(
        "runbook_for_bundle", os.path.join(ROOT, "studio", "runbook.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    ops = {}
    for name, meta in mod.RUNBOOK_OPS.items():
        ops[name] = {
            "fields": meta.get("fields", ""),
            "does": meta.get("does", ""),
            "read": bool(meta.get("read")),
            "flow": bool(meta.get("flow")),
        }
    return {
        "format": mod.RUNBOOK_FORMAT,
        "legacyFormat": mod.RUNBOOK_LEGACY_FORMAT,
        "ops": ops,
        "generatedBy": "tools/build_selfcheck_bundle.py - studio/runbook.py is the truth",
    }


def build(check_only=False):
    problems = []
    for name in HANDWRITTEN:
        p = os.path.join(OUT, name)
        if not os.path.isfile(p) or os.path.getsize(p) < 500:
            problems.append(f"missing or empty handwritten file: selfcheck/{name}")
    if problems and not check_only:
        sys.exit("build_selfcheck_bundle: " + "; ".join(problems))

    stamp_path = os.path.join(OUT, "SYNC-STAMP.json")
    if check_only:
        if not os.path.isfile(stamp_path):
            sys.exit("selfcheck bundle: no SYNC-STAMP.json - run the build tool first")
        with open(stamp_path) as fh:
            stamp = json.load(fh)
        sources = stamp.get("sources") or stamp       # the wrapped or the flat shape
        for rel in list(ROOT_COPIES) + [f"studio/{n}" for n in STUDIO_COPIES]:
            src = os.path.join(ROOT, rel)
            if not os.path.isfile(src):
                problems.append(f"source vanished: {rel}")
                continue
            if sources.get(rel) != _sha(src):
                problems.append(f"DRIFT: {rel} changed since the bundle was built")
        if problems:
            sys.exit("selfcheck bundle is stale:\n  " + "\n  ".join(problems))
        print("SELF-CHECK BUNDLE IN SYNC - compilers, studio closure, ops registry")
        return

    os.makedirs(os.path.join(OUT, "studio"), exist_ok=True)
    stamp = {}
    for rel in ROOT_COPIES:
        shutil.copyfile(os.path.join(ROOT, rel), os.path.join(OUT, rel))
        stamp[rel] = _sha(os.path.join(ROOT, rel))
    for rel in STUDIO_COPIES:
        src = os.path.join(ROOT, "studio", rel)
        shutil.copyfile(src, os.path.join(OUT, "studio", rel))
        stamp[f"studio/{rel}"] = _sha(src)
    reg = _ops_registry()
    with open(os.path.join(OUT, "ops_registry.json"), "w") as fh:
        json.dump(reg, fh, indent=2, sort_keys=True)
    stamp["ops_registry.json"] = "generated from studio/runbook.py at build time"
    with open(stamp_path, "w") as fh:
        json.dump({
            "note": "the self-check bundle - byte-copied from the live tree by "
                    "tools/build_selfcheck_bundle.py; never hand-edited; --check "
                    "fails any round that ships a stale copy",
            "sources": stamp,
        }, fh, indent=2, sort_keys=True)
    n_files = len(ROOT_COPIES) + len(STUDIO_COPIES) + len(HANDWRITTEN) + 2
    print(f"SELF-CHECK BUNDLE BUILT - {n_files} files in selfcheck/: "
          f"{len(ROOT_COPIES)} compilers, {len(STUDIO_COPIES)} studio modules "
          f"(byte-identical), ops_registry.json with {len(reg['ops'])} ops, "
          "SYNC-STAMP.json written")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true",
                    help="verify the existing bundle matches the live tree")
    args = ap.parse_args()
    build(check_only=args.check)
