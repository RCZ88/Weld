"""DesignBridge Studio — the server package.

The Studio used to be one 7,600-line file. It is now a package of focused
modules with the code otherwise unchanged:

    studio/config.py          default UI + engine settings
    studio/util.py            small shared helpers
    studio/seeds.py           seed assets for a fresh workspace
    studio/dsl.py             reading design text (extraction, splitting, tracks)
    studio/extract.py         pulling JSON / zone blocks out of AI replies
    studio/palette.py         colour helpers
    studio/compile_bridge.py  bridge to designbridge.py / structurebridge.py
    studio/payload.py         viewport payloads (mesh, slots, structure lights)
    studio/styles.py          style locks, budgets, constraint text
    studio/blockshape.py      one-block-shape envelope measurement
    studio/guides.py          long prompt text constants
    studio/prompts.py         the master asset-build prompt
    studio/prompts_batch.py   batch JSON round-trip prompts (slotmap, shapes)
    studio/storage/           StudioStorage, split into mixins
    studio/http_api.py        HTTP routing and static file serving
    studio/runbook.py         the runbook executor (AI sequence -> one apply)

Run the server with the thin entry point in the bundle root:

    python3 studio_server.py --port 8765 --workspace ./workspace
"""

from pathlib import Path
import sys

# The compilers (designbridge.py, structurebridge.py) live next to
# studio_server.py, one level above this package. Make sure that directory is
# importable no matter where the server was started from.
_BUNDLE_ROOT = Path(__file__).resolve().parent.parent
if str(_BUNDLE_ROOT) not in sys.path:
    sys.path.insert(0, str(_BUNDLE_ROOT))
