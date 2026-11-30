"""Pulling JSON and zone blocks out of AI replies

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

from studio.dsl import FENCE_RE



def extract_zone_lines(text: str) -> list:
    body = text or ""
    fence = re.search(r"```[A-Za-z]*\s*(.*?)```", body, re.S)
    if fence:
        body = fence.group(1)
    out = []
    for raw in body.splitlines():
        if raw.strip().lower().startswith("zone"):
            out.append(raw.rstrip())
    return out



def extract_json_block(text: str, fmt_prefix: str = "", accept=None) -> dict:
    """Pull one JSON object out of an AI reply.

    Models fence it, prefix it with prose, or send it bare, so all three are
    accepted; the first object that parses and carries the expected shape
    wins. A reply that is only prose fails loudly rather than silently
    applying nothing. `accept` is an extra shape test for a caller whose
    reply can legitimately be a bare map rather than a tagged object.
    """
    body = text or ""
    cands = []
    for m in re.finditer(r"```[A-Za-z]*\s*(.*?)```", body, re.S):
        cands.append(m.group(1))
    cands.append(body)
    for chunk in cands:
        chunk = chunk.strip()
        start = chunk.find("{")
        while start != -1:
            depth, end = 0, -1
            for i in range(start, len(chunk)):
                if chunk[i] == "{":
                    depth += 1
                elif chunk[i] == "}":
                    depth -= 1
                    if depth == 0:
                        end = i + 1
                        break
            if end == -1:
                break
            try:
                got = json.loads(chunk[start:end])
            except Exception:
                got = None
            if isinstance(got, dict):
                ok = (not fmt_prefix
                      or str(got.get("format", "")).startswith(fmt_prefix)
                      or any(k in got for k in ("bind", "shapes", "assets")))
                if accept and accept(got):
                    ok = True
                if ok:
                    return got
            start = chunk.find("{", start + 1)
    return {}



def _looks_like_slotmap(got: dict) -> bool:
    """True for the mapping shapes that do not carry a `format` line.

    A bare `{"asset_name": {"#hex": "texture"}}` is a legitimate answer and
    has no tag to recognise it by, so the values are the tell.
    """
    if not isinstance(got, dict):
        return False
    if isinstance(got.get("assets"), (list, dict)) or isinstance(got.get("bind"), dict):
        return True
    vals = list(got.values())
    return bool(vals) and all(isinstance(v, dict) for v in vals)



def merge_zones(dsl: str, lines: list) -> str:
    """Replace a zone of the same name, keep the rest, append the new ones."""
    def zname(l):
        return l.split("(", 1)[0].strip()[len("zone"):].strip().strip('"\'').lower()
    incoming = {zname(l) for l in lines}
    kept = [r.rstrip() for r in (dsl or "").splitlines()
            if not (r.strip().lower().startswith("zone") and zname(r) in incoming)]
    while kept and not kept[-1].strip():
        kept.pop()
    return "\n".join(kept) + "\n\n" + "\n".join(lines) + "\n"



def extract_json(text: str):
    """Pull the first JSON object out of whatever the model sent.

    Same tolerance as the DSL extractor: a fenced block, a bare object, or
    an object sitting in prose. Returns (obj, error_message).
    """
    if not text or not text.strip():
        return None, "nothing to parse"
    raw = text.replace("\r\n", "\n")
    candidates = []
    for m in FENCE_RE.finditer(raw):
        candidates.append(m.group(1))
    candidates.append(raw)
    # Also try the outermost {...} span, for a reply with prose either side.
    i, j = raw.find("{"), raw.rfind("}")
    if i >= 0 and j > i:
        candidates.append(raw[i:j + 1])
    last = "no JSON object found"
    for c in candidates:
        c = c.strip()
        if not c.startswith("{"):
            k, l = c.find("{"), c.rfind("}")
            if k < 0 or l <= k:
                continue
            c = c[k:l + 1]
        try:
            obj = json.loads(c)
            if isinstance(obj, dict):
                return obj, None
        except Exception as exc:
            last = str(exc)
    return None, last
