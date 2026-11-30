"""Small shared utilities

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


def png_dims(data: bytes):
    """(width, height) from a PNG's IHDR, or None if it is not a PNG.

    Read rather than trusted: an imported file is the one input here that
    nothing in this codebase produced.
    """
    if not data or len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    if data[12:16] != b"IHDR":
        return None
    try:
        w, h = struct.unpack(">II", data[16:24])
    except Exception:
        return None
    return (w, h) if 0 < w <= 4096 and 0 < h <= 4096 else None



def now_iso() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")



def now_hhmm() -> str:
    return datetime.datetime.now().strftime("%H:%M")



def safe_slug(val: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (val or "").strip().lower()).strip("_")
    return cleaned or f"design_{uuid.uuid4().hex[:6]}"
