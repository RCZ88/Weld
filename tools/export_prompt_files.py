#!/usr/bin/env python3
"""Write / check THE PROMPT FILES - prompts/, one .md per library entry.

(2026.12.23-8) WHY-FIRST, the operator's words, verbatim:

  "how is the prompts stored btw? in markdown files? it shouldn't be
   really on codes directly no? so it will be clear if it's on its own
   file right?"

The honest answer this tool ships: the CODE is the source of truth for
every prompt - round-trip prompts are TEMPLATES that bake the live
library state at call time (their text changes with the library, so a
file copy would be a lie the moment anything is created, renamed or
filed), and the one-way manuals and system texts are static texts that
happen to live in .py files because that is where their single copy is
maintained. What the operator asked for - "so it will be clear if it's
on its own file" - is a READABLE COPY of every prompt as its own file,
and that is exactly what this generates:

  prompts/<id>.md    one file per PROMPT LIBRARY entry: a small header
                     (title, group, kind, source, the build stamp it was
                     generated under, the honest baked/placeholder state)
                     then the full prompt text;
  prompts/README.md  the storage model, stated honestly, plus the
                     generated inventory table.

The files are GENERATED - never hand-edited. After editing any prompt
builder in studio/ or designbridge.py, re-run the tool:

    python3 tools/export_prompt_files.py            # write prompts/
    python3 tools/export_prompt_files.py --check   # the drift gate

--check mirrors tools/build_selfcheck_bundle.py's gate: it rebuilds
every file in memory and exits 1 naming every file that is missing or
whose content drifted from what the tool would write today (a prompt
edited without re-running the tool, or a new build stamp). The in-app
PROMPT LIBRARY (PROMPTS page) always shows the live truth; these files
are its readable, committed shadow.

Workspace-dependent prompts (the plan prompt, the world asks, the
batch asks, ...) are baked over a THROWAWAY sample workspace created
for the run - the same three seeded demo assets every fresh workspace
ships - and every such file says so in its header. The live bake in
the app lists the operator's REAL assets; that is the difference, and
it is written down rather than hidden.
"""
import argparse
import os
import re
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "prompts")
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)


def _build_stamp() -> str:
    """The build stamp WITHOUT importing the server module (this is a
    CLI tool; it reads the one line it needs)."""
    try:
        with open(os.path.join(ROOT, "studio", "http_api.py"),
                  encoding="utf-8") as fh:
            m = re.search(r'^BUILD_ID\s*=\s*"([^"]+)"', fh.read(), re.M)
        if m:
            return m.group(1)
    except Exception:
        pass
    return "unknown-build"


STAMP = _build_stamp()

STORAGE_MODEL = (
    "THE STORAGE MODEL, STATED HONESTLY. The code is the source of truth "
    "for every prompt in this folder. Round-trip prompts (the plan prompt, "
    "the world asks, the batch asks, the per-asset asks) are TEMPLATES: "
    "their text is baked with the live library state at call time - your "
    "real assets, folders, colours, textures, the open rig's bones - so a "
    "static file copy would be wrong the moment anything in the library "
    "changes; the builders in studio/ (and designbridge.py beside them) are "
    "where those prompts live, because that is the only place they can "
    "stay true. One-way manuals and system texts (the 17 Manual Packer "
    "manuals, the briefings, the setup prompt) are static: their single "
    "copy is maintained in studio/ modules, and the file you are reading "
    "is that copy's readable shadow - the code is still the truth, but "
    "the text never changes with the workspace. These files are GENERATED "
    "by tools/export_prompt_files.py; edit the builders, then re-run the "
    "tool (--check fails any round that ships a stale copy). The in-app "
    "PROMPT LIBRARY - the PROMPTS page's PROMPT LIBRARY button - always "
    "shows the live truth, read-only, including the live-baked round trips "
    "that no file can honestly hold."
)

SAMPLE_WORKSPACE_NOTE = (
    "Baked over a throwaway sample workspace (the three seeded demo "
    "assets a fresh workspace ships) at generation time - in the app this "
    "prompt bakes YOUR live library instead."
)


def _sample_project(storage, need):
    """A real asset from the sample workspace, so per-asset prompts in
    the exported files show a real bake (of the demo asset) rather than
    a placeholder. need: 'model' or 'any'."""
    try:
        boot = storage.get_bootstrap_state()
        projects = boot.get("projects") or {}
    except Exception:
        return None
    ids = sorted(projects)
    if need == "model":
        for pid in ids:
            if str(projects[pid].get("track") or "").lower() == "model":
                return projects[pid]
        return None
    return projects[ids[0]] if ids else None


def _file_text(entry_id, view, header_extra=""):
    """The full content of prompts/<id>.md - header + text."""
    state = ("live-baked" if view.get("baked")
             else "PLACEHOLDER" if view.get("placeholder")
             else "static reference")
    lines = [
        "<!-- GENERATED FILE - tools/export_prompt_files.py, build "
        f"{STAMP}. -->",
        "<!-- The in-app PROMPT LIBRARY is the live truth. Edit the "
        "builders in studio/,",
        "     never this file; then re-run the tool (its --check gate "
        "fails any stale copy). -->",
        "",
        f"# {view.get('title') or entry_id}",
        "",
        f"- **id**: `{entry_id}`  ·  **group**: {view.get('_group', '')}"
        f"  ·  **kind**: {view.get('_kind', '')}",
        f"- **source**: `{view.get('_source', '')}`",
        f"- **size**: {(view.get('chars') or 0):,} chars · **state**: "
        f"{state}",
    ]
    note = str(view.get("note") or "").strip()
    if note:
        lines.append(f"- {note}")
    if header_extra:
        lines.append(f"- {header_extra}")
    lines += ["", "---", ""]
    lines.append(str(view.get("text") or ""))
    return "\n".join(lines).rstrip() + "\n"


def _readme_text(rows):
    lines = [
        "<!-- GENERATED FILE - tools/export_prompt_files.py, build "
        f"{STAMP}. -->",
        "<!-- Regenerate with: python3 tools/export_prompt_files.py -->",
        "",
        "# PROMPTS/ — every prompt the studio can produce, as its own file",
        "",
        "(2026.12.23-8) The operator asked: \"how is the prompts stored "
        "btw? in",
        "markdown files? it shouldn't be really on codes directly no? so it",
        "will be clear if it's on its own file right?\" — one .md per "
        "prompt,",
        "generated from the same registry the in-app PROMPT LIBRARY "
        "reads.",
        "",
        STORAGE_MODEL,
        "",
        "One file per library entry below. Rows marked PLACEHOLDER "
        "(and every",
        "per-asset prompt) are shown with a placeholder because their "
        "real",
        "text needs an open asset or the live library - open the asset "
        "in the",
        "app and the in-app library bakes the live version. Rows marked",
        "live-baked were baked over the sample workspace described in "
        "their",
        "header; in the app they bake YOUR library instead.",
        "",
        "| file | title | group | kind |",
        "|---|---|---|---|",
    ]
    for fname, title, group, kind in rows:
        title = (title or "").replace("|", "/")
        lines.append(f"| [{fname}]({fname}) | {title} | {group} | {kind} |")
    lines += [
        "",
        "The read-only law: the PROMPT LIBRARY adds zero copy buttons -",
        "the copy doors stay where they always were (the prompt shelf, "
        "the",
        "Manual Packer, the workbench). These files exist to CHECK the",
        "prompts, not to ship them to an AI by hand.",
        "",
    ]
    return "\n".join(lines)


def build(check_only=False):
    # The registry is the one truth for what exists; importing it also
    # imports the studio modules that own every grammar.
    from studio.prompt_library import library_list, library_view
    from studio.storage import StudioStorage

    listing = library_list()
    rows = listing.get("prompts") or []
    if not check_only:
        os.makedirs(OUT, exist_ok=True)

    tmp = tempfile.mkdtemp(prefix="prompt_files_ws_")
    storage = None
    try:
        from pathlib import Path
        storage = StudioStorage(Path(tmp))
    except Exception as exc:
        if not check_only:
            print("export_prompt_files: could not open a sample workspace: "
                  + str(exc))

    problems = []
    inventory = []
    for row in rows:
        eid = row["id"]
        need = row.get("needsAsset")
        proj = _sample_project(storage, need) if (storage and need) else None
        view = library_view(eid, project=proj, storage=storage,
                            base_url="http://127.0.0.1:8765")
        if not view.get("ok"):
            # The library never lies: the file carries the honest error
            # as its body, clearly labelled, rather than a made-up text.
            view = {
                "ok": False, "title": row["title"],
                "chars": 0, "baked": False, "placeholder": True,
                "note": row.get("note") or "",
                "text": ("THE LIBRARY'S HONEST ANSWER: this prompt could "
                         "not be baked for the files - " +
                         str(view.get("error") or "unknown error") +
                         ". Open the studio and read it in the in-app "
                         "PROMPT LIBRARY, which bakes it live."),
            }
        view["_group"] = row["group"]
        view["_kind"] = row["kind"]
        view["_source"] = row["source"]
        # The header carries the honest provenance of THIS copy: baked
        # over the throwaway sample workspace / its demo asset, or a
        # placeholder, or static. Never let a sample bake pass itself
        # off as the operator's live one.
        workspace_baked = eid in ("plan", "jsonpick", "world-build",
                                  "world-tex", "slotmap-batch",
                                  "blockshapes", "fix-batch",
                                  "restyle-batch", "coder-brief",
                                  "edit-batch")
        if workspace_baked:
            extra = SAMPLE_WORKSPACE_NOTE
        elif need and view.get("baked"):
            extra = ("Baked against the sample workspace's seeded demo "
                     "asset - in the app this bakes against YOUR open "
                     "asset.")
        elif need and view.get("placeholder"):
            extra = ("PLACEHOLDER copy: the in-app library bakes this "
                     "against the open asset - open one and view it there.")
        else:
            extra = ""
        expected = _file_text(eid, view, extra)
        fname = eid + ".md"
        inventory.append((fname, row["title"], row["group"], row["kind"]))
        path = os.path.join(OUT, fname)
        if check_only:
            if not os.path.isfile(path):
                problems.append(f"missing: prompts/{fname}")
                continue
            with open(path, encoding="utf-8") as fh:
                current = fh.read()
            if current != expected:
                problems.append(f"DRIFT: prompts/{fname} no longer matches "
                                "what the tool would write - a prompt "
                                "changed without re-running the export")
        else:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(expected)

    readme = _readme_text(inventory)
    readme_path = os.path.join(OUT, "README.md")
    if check_only:
        if not os.path.isfile(readme_path):
            problems.append("missing: prompts/README.md")
        else:
            with open(readme_path, encoding="utf-8") as fh:
                if fh.read() != readme:
                    problems.append("DRIFT: prompts/README.md - re-run the "
                                    "export tool")
    else:
        with open(readme_path, "w", encoding="utf-8") as fh:
            fh.write(readme)

    if storage is not None:
        shutil.rmtree(tmp, ignore_errors=True)

    if check_only:
        if problems:
            sys.exit("prompts/ is stale:\n  " + "\n  ".join(problems))
        print(f"PROMPTS/ IN SYNC - {len(inventory)} prompt files + the "
              f"README match the live builders (build {STAMP})")
        return

    total = sum(os.path.getsize(os.path.join(OUT, f))
                for f in os.listdir(OUT) if f.endswith(".md"))
    print(f"PROMPTS/ WRITTEN - {len(inventory)} prompt files + README.md "
          f"under build {STAMP} "
          f"({total / 1024:.0f} KB total). The in-app PROMPT LIBRARY "
          "remains the live truth; --check fails any future drift.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(
        description="write / check the prompts/ file copies of every "
                    "PROMPT LIBRARY entry")
    ap.add_argument("--check", action="store_true",
                    help="verify prompts/ matches what the tool would "
                         "write today (the drift gate)")
    args = ap.parse_args()
    build(check_only=args.check)
