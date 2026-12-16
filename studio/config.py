"""Configuration defaults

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


DEFAULT_SETTINGS = {
    "libraryView": "list",
    "libraryAnim": False,
    "leftWidth": 342,
    "rightWidth": 486,
    "leftCollapsed": False,
    "rightCollapsed": False,
    "orthoCollapsed": False,
    "dockCollapsed": False,
    "activeProjectId": "stalker_mob",
    "activeMode": "edit",
    "activeRightTab": "workbench",
    "autoFork": False,
    "includeReport": True,
    "fullDslSpec": False,
    "wireframe": False,
    "autoRotate": False,
    "ghostOverlay": False,
    "scaleCage": False,
    "cameraPreset": "iso",
    "llmEnabled": False,
    "llmProvider": "ollama",
    "llmEndpoint": "http://127.0.0.1:11434/v1/chat/completions",
    "llmModel": "qwen2.5-coder:7b",
    "llmApiKey": "",
    "llmAutoCompile": True,
    # (2026.12.16-1) BIG COPIES, SPLIT INTO FILES: when a copy that goes
    # back to the AI (the session context, a report, the world prompt's
    # COMPLETE view) exceeds splitCopyMax in splitCopyUnit, it lands as
    # numbered .txt files instead of one giant paste.
    "splitCopyOn": True,
    "splitCopyUnit": "chars",        # 'chars' | 'words'
    "splitCopyMax": 20000,
    # The texture-mapping prompt's two toggles (the ask row): the selected
    # folder's textures are listed by default; the models' colour lists can
    # be dropped for a smaller round.
    "slotmapPromptTextures": True,
    "slotmapPromptColours": True,
    # Per-asset shape budgets: {projectId: {complexity, symmetry, ...}}
    "styles": {},
    # Standing art direction, shared by every asset, plus named presets
    "styleLock": "",
    "styleLockOn": True,
    "styleLockPresets": {},
    # Last parsed style spec, rendered visually in the SETUP panel.
    "styleSpec": {},
}
