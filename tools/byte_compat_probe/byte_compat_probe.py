#!/usr/bin/env python3
"""The game-side byte-compat probe (Task-2 handoff, option b).

Two modes:

  fingerprint <tree_root> <corpus.json> <out.json>
      Compile every corpus document inside <tree_root> and emit one
      normalised fingerprint per document (report hash, wire-layer
      hashes, export bytes hash). Two trees that agree produce
      identical out.json files.

  shipped <tree_root> <corpus.json> <shipped_dir>
      Compile every corpus document and, where a shipped
      <name>.structure.json / <name>.boxmodel.json exists for it in
      <shipped_dir>, compare the fresh export's BYTES against the
      shipped file's bytes. Verdicts per document:

        MISSING         no shipped file under that name
        MATCH           byte-for-byte identical
        ADDITIVE_ONLY   identical after removing the additive R7 units
                        header (units/cellsPerMetre/voxPerMetre) - the
                        one sanctioned delta, not a wire break
        DISAGREE        the frozen bytes differ - a wire break

The corpus is [{"id": ..., "label": ..., "dsl": "..."}, ...]. Corpus
size is printed with every verdict so a small N can never stand in for
the full corpus. Adapted from the Task-E runner (a2_taske_runner.py);
it shares no state with it.
"""
import hashlib
import json
import os
import re
import sys

_DATE_RX = re.compile(r"\d{4}[./-]\d{1,2}[./-]\d{1,2}(-\d+)?|[A-Z][a-z]{2} \d{4}")


def _norm(text):
    return _DATE_RX.sub("<date>", str(text or ""))


def _hash(text):
    return hashlib.sha256(_norm(text).encode("utf-8", "replace")).hexdigest()[:16]


def load_tree(tree_root):
    sys.path.insert(0, tree_root)
    for m in [k for k in list(sys.modules) if k.split(".")[0] in
              ("studio", "designbridge", "structurebridge", "florabridge")]:
        del sys.modules[m]
    from studio.compile_bridge import compile_source          # noqa: E402
    import structurebridge as sb                              # noqa: E402
    return compile_source, sb


def fingerprint(compile_source, sb, dsl):
    r = compile_source(dsl)
    fp = {
        "kind": r.kind, "status": r.status, "errors": r.errors,
        "warnings": r.warnings, "bounds": r.bounds, "struct": r.struct,
        "anim": r.anim, "verdicts": r.verdicts,
        "report": _hash(r.report),
    }
    doc = r.doc
    if r.kind == "structure" and doc is not None:
        cells = sorted(doc.cells.items())
        fp["cells"] = len(cells)
        fp["packed"] = _hash(json.dumps([[list(k), c.packed()] for k, c in cells]))
        fp["size"] = list(getattr(doc, "size", ()))
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            p = os.path.join(td, "x.structure.json")
            sb.export_json(doc, p)
            raw = open(p, encoding="utf-8").read()
            fp["export_json"] = _hash(raw)
            core = json.loads(raw)
            for k in ("units", "cellsPerMetre", "voxPerMetre"):
                core.pop(k, None)
            fp["export_core"] = _hash(json.dumps(core, sort_keys=True))
    elif r.kind == "model" and doc is not None:
        import tempfile
        import designbridge as db
        with tempfile.TemporaryDirectory() as td:
            p = os.path.join(td, "x.boxmodel.json")
            db.export_strata_json(doc, p)
            fp["export_json"] = _hash(open(p, encoding="utf-8").read())
    elif r.kind == "flora" and doc is not None:
        import florabridge as fb
        tris = fb.build(doc) or []
        fp["flora_tris"] = len(tris)
        flat = []
        for tri in tris:
            pts = [[round(float(c), 6) for c in pt] for pt in tri[0:3]]
            flat.append([pts, list(tri[3])])
        fp["flora_hash"] = _hash(json.dumps(flat))
    elif r.kind == "texture" and doc is not None:
        fp["tex_size"] = getattr(doc, "size", None)
    return fp, r


def export_bytes(compile_source, sb, dsl):
    """The fresh export's raw bytes for a document, or None."""
    r = compile_source(dsl)
    doc = r.doc
    if doc is None:
        return None, r.kind
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        if r.kind == "structure":
            p = os.path.join(td, "x.structure.json")
            sb.export_json(doc, p)
        elif r.kind == "model":
            import designbridge as db
            p = os.path.join(td, "x.boxmodel.json")
            db.export_strata_json(doc, p)
        else:
            return None, r.kind
        return open(p, "rb").read(), r.kind


ADDITIVE_KEYS = ("units", "cellsPerMetre", "voxPerMetre")


def main():
    if len(sys.argv) < 5 or sys.argv[1] not in ("fingerprint", "shipped"):
        print(__doc__)
        return 2
    mode, tree, corpus_path = sys.argv[1], sys.argv[2], sys.argv[3]
    corpus = json.load(open(corpus_path, encoding="utf-8"))
    compile_source, sb = load_tree(tree)

    if mode == "fingerprint":
        out = {}
        for item in corpus:
            try:
                fp, _r = fingerprint(compile_source, sb, item["dsl"])
                out[item["id"]] = fp
            except Exception as exc:
                out[item["id"]] = {"exception": f"{type(exc).__name__}: {exc}"}
        json.dump(out, open(sys.argv[4], "w", encoding="utf-8"), indent=1, sort_keys=True)
        print(f"{tree}: {len(out)} fingerprints (corpus {len(corpus)}) -> {sys.argv[4]}")
        return 0

    shipped_dir = sys.argv[4]
    verdicts = {"MATCH": [], "ADDITIVE_ONLY": [], "DISAGREE": [], "MISSING": []}
    for item in corpus:
        name = item["id"]
        try:
            fresh, kind = export_bytes(compile_source, sb, item["dsl"])
        except Exception as exc:
            verdicts["DISAGREE"].append((name, f"compile exception: {exc}"))
            continue
        ext = ".structure.json" if kind == "structure" else ".boxmodel.json"
        candidates = [os.path.join(shipped_dir, name + ext),
                      os.path.join(shipped_dir, os.path.basename(name) + ext)]
        path = next((c for c in candidates if os.path.isfile(c)), None)
        if fresh is None or path is None:
            verdicts["MISSING"].append((name, "no shipped export under this name"))
            continue
        shipped = open(path, "rb").read()
        if shipped == fresh:
            verdicts["MATCH"].append((name, ""))
            continue
        try:
            s_core = json.loads(shipped)
            f_core = json.loads(fresh)
            for k in ADDITIVE_KEYS:
                s_core.pop(k, None)
                f_core.pop(k, None)
            if s_core == f_core:
                verdicts["ADDITIVE_ONLY"].append((name, "differs only by the R7 units header"))
                continue
        except Exception:
            pass
        verdicts["DISAGREE"].append((name, f"{len(shipped)}B shipped vs {len(fresh)}B fresh"))
    print("=" * 72)
    print(f"SHIPPED-MODE VERDICT (corpus {len(corpus)} documents) - {tree}")
    print("=" * 72)
    for v in ("MATCH", "ADDITIVE_ONLY", "DISAGREE", "MISSING"):
        print(f"  {v:13} {len(verdicts[v])}")
        for name, why in verdicts[v][:20]:
            print(f"     {name}  {why}")
    return 1 if verdicts["DISAGREE"] else 0


if __name__ == "__main__":
    sys.exit(main())
