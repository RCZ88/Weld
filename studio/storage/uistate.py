"""THE PERSISTENT UI STATE (2026.12.20-7)

The operator's demand, verbatim in spirit: "the tabs must be saved into a
PERSISTENT DATABASE so when I reload, or when a new version changes, it
still opens the tabs - the exact state of that specific tab when it was
minimized or saved."

The old tab store lived in localStorage under `designbridge.win.tabs`, and
73-windows.js WIPED every `designbridge.win.*` key whenever the build
stamp changed - so every version change threw the operator's tabs away,
and a reload only kept them when the same build came back. This module is
the server-side half of the fix: one JSON file in the WORKSPACE (the same
folder that survives zips, restores and version swaps), written merged,
read whole, capped at a sane size so a bug can never grow it unbounded.

Contract:
    ui_state_get()        -> {"ok", "state": {...}}      (whatever was saved)
    ui_state_save(body)   -> merge body["state"] into the file, return it.

The client (73-windows.js) PUTs the tab strip, window positions and the
per-window state snapshots here (debounced), and on boot reads this BEFORE
falling back to localStorage - so tabs survive reloads AND version stamps.
"""

import json
import threading

from studio.util import now_iso

_MAX_STATE_BYTES = 512 * 1024          # generous; a tab strip is ~2 KB
_lock = threading.Lock()


class UiStateMixin:

    def _ui_state_path(self):
        root = getattr(self, "root", None)
        if root is None:
            return None
        return root / "ui_state.json"

    def ui_state_get(self) -> dict:
        path = self._ui_state_path()
        if path is None or not path.exists():
            return {"ok": True, "state": {}}
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return {"ok": True, "state": data if isinstance(data, dict) else {}}
        except Exception:
            return {"ok": True, "state": {}, "error": "ui_state.json unreadable - ignored"}

    def ui_state_save(self, body: dict) -> dict:
        path = self._ui_state_path()
        if path is None:
            return {"ok": False, "error": "no workspace to save into"}
        incoming = (body or {}).get("state")
        if not isinstance(incoming, dict):
            return {"ok": False, "error": "state must be an object"}
        with _lock:
            current = {}
            try:
                if path.exists():
                    loaded = json.loads(path.read_text(encoding="utf-8"))
                    if isinstance(loaded, dict):
                        current = loaded
            except Exception:
                current = {}
            # Merge: the top level is sections (tabs / positions /
            # windowState / ...), each section REPLACED wholesale - the
            # client always sends the complete current section.
            for k, v in incoming.items():
                current[k] = v
            current["updatedAt"] = now_iso()
            blob = json.dumps(current, ensure_ascii=False)
            if len(blob.encode("utf-8")) > _MAX_STATE_BYTES:
                return {"ok": False,
                        "error": f"refused: {len(blob)} bytes of UI state is a bug, not a layout"}
            path.write_text(blob, encoding="utf-8")
        return {"ok": True, "state": current}
