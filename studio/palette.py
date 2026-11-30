"""Colour helpers: hex, palettes, nearest matches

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


_HEX_RE = re.compile(r"#[0-9a-fA-F]{6}\b")



def _rgb(h: str) -> tuple:
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))



def palette_of(lock_text: str) -> list:
    """Every hex colour named in the style lock, in the order it appears."""
    seen, out = set(), []
    for h in _HEX_RE.findall(lock_text or ""):
        u = h.upper()
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out



# The name is an identifier immediately before the hex; between them a brief
# may put any punctuation: `shadow` (`#22252A`), shadow = #22252A, shadow:
# #22252A. The gap class excludes letters and digits, so a match can never
# reach back across a preceding word such as "and".
_NAMED_RE = re.compile(r"([A-Za-z][A-Za-z0-9_\-]{1,31})[^A-Za-z0-9#]{0,12}(#[0-9a-fA-F]{6})")


_PAL_STOP = ("color", "colour", "colors", "colours", "hex", "and", "or", "the",
             "is", "to", "in", "of", "with", "rgb")



def named_palette(lock_text: str) -> list:
    """(name, hex) pairs named in a style text, in the order written.

    A brief that says `oxidized_copper (#4E7D70)` is naming a palette entry,
    not just a colour, and the model has to be told both halves: the name is
    how the brief refers to it, the hex is what the grammar accepts. Without
    the table the model carries the mapping in prose and drifts.
    """
    out, seen = [], set()
    for raw_name, hx in _NAMED_RE.findall(lock_text or ""):
        nm = raw_name.strip("-_").lower()
        u = hx.upper()
        if not nm or u in seen or nm in _PAL_STOP:
            continue
        seen.add(u)
        out.append((nm, u))
    return out



def palette_table(lock_text: str) -> str:
    """The named palette, as a block for the prompt."""
    pairs = named_palette(lock_text)
    if not pairs:
        return ""
    L = ["THE PALETTE - these names are how the brief refers to each colour.",
         "Write the HEX in `color=`; the grammar does not accept the names."]
    width = max(len(n) for n, _ in pairs)
    for nm, hx in pairs:
        L.append(f"  {nm.ljust(width)}  {hx}")
    L.append("Use no colour outside this list.")
    return "\n".join(L)



def nearest_in_palette(h: str, palette: list) -> tuple:
    """(nearest allowed hex, distance). Plain RGB distance is enough here -
    the palettes are small and well separated, and a perceptual metric would
    only move the answer on ties nobody can see."""
    target = _rgb(h)
    best, bd = "", 1e9
    for p in palette:
        d = sum((target[i] - _rgb(p)[i]) ** 2 for i in range(3)) ** 0.5
        if d < bd:
            best, bd = p, d
    return best, bd
