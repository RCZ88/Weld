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


def png_decode_rgba(data: bytes):
    """(width, height, [r,g,b,a] flat list) from a PNG, or None.

    (2026.12.16-7) The texture importer needs the PIXELS of an imported
    PNG - not its dimensions - to auto-derive a PBR material map from
    luminance. Pure stdlib decode of the formats exporters actually emit:
    8-bit grayscale, gray+alpha, RGB, RGBA and palette (with tRNS), all
    five scanline filters, no interlacing. A PNG this cannot read returns
    None and the importer says so honestly instead of guessing.
    """
    import zlib
    if not data or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    pos, ihdr, plte, trns, idat = 8, None, None, None, []
    while pos + 8 <= len(data):
        ln, tag = struct.unpack(">I", data[pos:pos + 4])[0], data[pos + 4:pos + 8]
        blob = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if tag == b"IHDR":
            ihdr = blob
        elif tag == b"PLTE":
            plte = blob
        elif tag == b"tRNS":
            trns = blob
        elif tag == b"IDAT":
            idat.append(blob)
        elif tag == b"IEND":
            break
    if not ihdr:
        return None
    w, h, depth, ctype, comp, filt, inter = struct.unpack(">IIBBBBB", ihdr[:13])
    if depth != 8 or comp or filt or inter:
        return None
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(ctype)
    if channels is None:
        return None
    try:
        raw = zlib.decompress(b"".join(idat))
    except Exception:
        return None
    stride = w * channels
    if len(raw) < (stride + 1) * h:
        return None
    out = []
    prev = [0] * stride
    for y in range(h):
        off = y * (stride + 1)
        ftype = raw[off]
        line = list(raw[off + 1:off + 1 + stride])
        if ftype == 1:      # Sub
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 255
        elif ftype == 2:    # Up
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif ftype == 3:    # Average
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif ftype == 4:    # Paeth
            for i in range(stride):
                a = line[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pred = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pred) & 255
        prev = line
        for x in range(w):
            i = x * channels
            if ctype == 3:  # palette
                pi = line[i] * 3
                r, g, b = (plte[pi:pi + 3] if plte and pi + 3 <= len(plte)
                           else (0, 0, 0))
                a = trns[line[i]] if (trns and line[i] < len(trns)) else 255
            elif ctype == 0:
                r = g = b = line[i]; a = 255
            elif ctype == 4:
                r = g = b = line[i]; a = line[i + 1]
            else:
                r, g, b = line[i], line[i + 1], line[i + 2]
                a = line[i + 3] if ctype == 6 else 255
            out.extend((r, g, b, a))
    return (w, h, out)



def now_iso() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")



def now_hhmm() -> str:
    return datetime.datetime.now().strftime("%H:%M")



def safe_slug(val: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (val or "").strip().lower()).strip("_")
    return cleaned or f"design_{uuid.uuid4().hex[:6]}"
