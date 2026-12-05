#!/usr/bin/env python3
"""
DesignBridge Studio v2 — Local-First Storage, CAD & LLM Relay Server (Stdlib Only)
==================================================================================
Zero external pip dependencies. The server itself now lives in the studio/
package; this file is only the command-line entry point.

  python3 studio_server.py --port 8765 --workspace ./workspace

What the package contains (see studio/__init__.py for the full map):

  studio/storage/    SQLite (WAL) storage: projects, git-style branch/commit
                     DAGs, prompt & chat history, thumbnails, settings — plus
                     a human-readable filesystem mirror under workspace/.
  studio/http_api.py every /api route, static file serving and the optional
                     direct LLM relay (OpenAI-compatible, Gemini, Ollama).
  studio/prompts*.py the prompt builders that teach a text model the grammar.
  studio/runbook.py  executes a pasted AI "runbook" — a whole sequence of
                     studio operations in one JSON — in a single apply.

The compilers stay single files on purpose: designbridge.py (models, props,
textures) and structurebridge.py (buildings) paste straight into any AI code
sandbox, so they are never split.
"""

import argparse
import datetime
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path

from studio.compile_bridge import HAS_DESIGNBRIDGE
from studio.http_api import make_handler, resolve_ui_path
from studio.storage import StudioStorage


class StudioServer(ThreadingHTTPServer):
    """ThreadingHTTPServer that does not print tracebacks for hangups.

    A browser tab closing mid-download, a fetch the UI aborted, a page
    refreshed while a long plan was building: all of them kill the socket
    under a worker thread, and socketserver's default handle_error prints
    the whole BrokenPipeError traceback to the operator's console - noise
    that read like a crash (2026.12.5-1). The request-level guards in
    studio/http_api.py already swallow the write; this catches anything
    that still escapes, quietly, with one honest line.
    """
    daemon_threads = True

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)



def main():
    parser = argparse.ArgumentParser(description="DesignBridge Studio v2 Local SQLite + Disk Server")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port number (default: 8765)")
    parser.add_argument("--workspace", default="./workspace", help="Directory for studio.db & project files")
    parser.add_argument("--repair", action="store_true",
                        help="Recompile every stored revision and write its true status. "
                        "Never deletes anything; fixes verdicts left by older builds.")
    parser.add_argument("--replace-examples", action="store_true",
                        help="Swap only the three built-in demo assets for current ones. "
                        "Skips any you have added revisions to.")
    parser.add_argument("--audit", action="store_true",
                        help="Report which stored revisions disagree with the compiler, and change nothing.")
    parser.add_argument("--rebuild-from-disk", action="store_true",
                        help="Import every project file on disk that the database does not "
                             "know about. The boot does this anyway; the flag does it and stops.")
    parser.add_argument("--backup-now", action="store_true",
                        help="Snapshot studio.db + projects/ into workspace/backups/ and stop.")
    parser.add_argument("--restore-backup", metavar="NAME",
                        help="Put one backup from workspace/backups/ back (see --list-backups), then stop.")
    parser.add_argument("--list-backups", action="store_true",
                        help="List the backups in workspace/backups/.")
    parser.add_argument(
        "--ui",
        default=None,
        help="Path to Studio HTML file (default: auto-detect index.html next to studio_server.py)",
    )
    args = parser.parse_args()

    try:
        html_path = resolve_ui_path(args.ui)
    except FileNotFoundError as exc:
        parser.error(str(exc))

    storage = StudioStorage(Path(args.workspace))

    if args.list_backups:
        b = storage.list_backups()
        print(f"{len(b['backups'])} backup(s) in {storage.backups_dir()} (keeping {b['keep']}):")
        for x in b["backups"]:
            when = datetime.datetime.fromtimestamp(x["when"]).strftime("%Y-%m-%d %H:%M") if x["when"] else "?"
            print(f"  {x['name']}  {x['size']//1024} KB  {x['projects']} project(s)  {when}")
        return

    if args.restore_backup:
        r = storage.restore_backup(args.restore_backup)
        if r.get("ok"):
            print(f"Restored {r.get('files', 0)} file(s) from {r.get('name')} "
                  f"({r.get('reimported', 0)} asset(s) reimported).")
        else:
            print(f"Restore failed: {r.get('error')}")
        return

    if args.backup_now:
        r = storage.backup_workspace("cli")
        print(f"Backup written: {r.get('name')} ({r.get('files', 0)} file(s)).")
        return

    if args.rebuild_from_disk:
        n = storage.sync_disk_projects(verbose=True)
        print(f"{n} asset(s) imported from disk.")
        return

    if args.audit:
        a = storage.audit()
        print(f"Audited {a['total']} revision(s): {a['agree']} agree with the compiler, "
              f"{len(a['mismatched'])} do not.")
        for m in a["mismatched"]:
            print(f"  {m['project']}/{m['tag']}: stored {m['stored']}, actually {m['actual']} "
                  f"({m['errors']} error(s))")
        if a["mismatched"]:
            print("\nRun with --repair to write the true status, or --replace-examples "
                  "to refresh just the demo assets.")
        return

    if args.replace_examples:
        print("Replacing built-in demo assets...")
        r = storage.replace_examples()
        print(f"Replaced {len(r['replaced'])}, kept {len(r['skipped'])}.")

    if args.repair:
        print("Recompiling every stored revision...")
        r = storage.repair()
        print(f"Checked {r['checked']}: {r['corrected']} verdict(s) corrected, "
              f"{r['now_failing']} genuinely failing, {r['unchanged']} already right.")
        print("Source, notes, branches and prompt history were not touched.")

    # Maintenance flags do their work and stop, so they never leave a server
    # running unexpectedly. Start it the normal way afterwards.
    if args.repair or args.replace_examples:
        print("\nDone. Start the Studio normally:")
        print(f"  python3 studio_server.py --workspace {args.workspace}")
        return

    # Quietly check for revisions an older build mislabelled, and say so once.
    try:
        a = storage.audit()
        stale = len(a["mismatched"])
    except Exception:
        stale = 0

    # Safety net: one rotating snapshot per boot (at most every few hours),
    # then a quiet thread that keeps snapshotting while the server runs.
    try:
        if storage.boot_backup():
            print("Workspace backup written to workspace/backups/.")
        storage.start_backup_timer()
    except Exception as exc:
        print(f"(backup skipped: {exc})")

    handler = make_handler(storage, html_path)

    # Warm the slot cache in the background: every asset's colour slots
    # compiled once, ever (they are cached per revision in the slot_cache
    # table). Without this, the first slot-mapping door a big library
    # touches pays the whole compile bill in one request; with it, the
    # server fills the cache while the operator is still opening the UI.
    # Low priority, small sleeps, one pass - it never blocks a request.
    def _warm_slots():
        import time as _t
        try:
            boot = storage.get_bootstrap_state()
            ordered = sorted((boot.get("projects") or {}).items(),
                             key=lambda kv: (kv[1].get("name") or kv[0]).lower())
            for pid, p in ordered:
                if (p.get("track") or "") in ("texture", "structure", ""):
                    continue
                try:
                    storage.asset_slots(pid)
                except Exception:
                    pass
                _t.sleep(0.02)
        except Exception:
            pass
    import threading
    threading.Thread(target=_warm_slots, name="slot-cache-warmup", daemon=True).start()

    server = StudioServer((args.host, args.port), handler)
    print("============================================================")
    print(f"DesignBridge Studio v2 -> http://{args.host}:{args.port}")
    print(f"Studio UI              -> {html_path}")
    print(f"SQLite Database        -> {storage.db_path}")
    print(f"UI Settings JSON       -> {storage.settings_json_path}")
    print(f"Project Artifacts      -> {storage.projects_dir}")
    print(f"Backups                -> {storage.backups_dir()} (rotating, automatic)")
    print(f"CAD Compiler Bridge    -> {'ACTIVE (designbridge.py)' if HAS_DESIGNBRIDGE else 'BUILT-IN VALIDATOR'}")
    if stale:
        print("")
        print(f"!! {stale} stored revision(s) carry a status the compiler disagrees with.")
        print("   They were written by an older build and cannot compile as they stand.")
        print("   Your work is safe - nothing has been changed. To fix the labels:")
        print(f"     python3 studio_server.py --repair --workspace {args.workspace}")
        print("   To also refresh the three built-in demo assets:")
        print(f"     python3 studio_server.py --replace-examples --repair --workspace {args.workspace}")
    print("Press Ctrl+C to stop.")
    print("============================================================", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
