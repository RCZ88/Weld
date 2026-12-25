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


_REPORT_ROW_RE = re.compile(
    r"^\s*\[(ERROR|SYNTAX|WARN(?:ING)?|GEOMETRY)\]\s*(?:line\s+(\d+)\s*:\s*)?(.+)$")
_REPORT_FIX_RE = re.compile(r"^\s{6,}(?:FIX|fix|WHY|why)\s*:\s*(.+)$")


def parse_report_errors(report_text, limit: int = 30) -> list:
    """Structured error rows from a compiler report's own text.

    (2026.12.21-3) Every report the compilers emit carries the same
    shape -

        [ERROR] line 3: box needs from= and to= corners
                FIX: box from=(-4,0,-2) to=(4,12,2) color=#8a5a3a

    - and every batch surface (the intake receipt, the scope compile)
    needs the ROWS, not the wall of text, so the operator can copy all
    the errors as one strata.fixpack.v1 without opening each asset.
    Returns [{"sev", "line", "message", "fix"?}, ...]; WARN rows carry
    sev "WARN", everything else "ERROR". The message and the fix are the
    compiler's own words - nothing is invented here.

    A report names the same problem twice on purpose (the ERRORS block
    and the SYNTAX ERRORS block repeat each other), so (sev, line,
    message) triples are DEDUPED: the row count matches the compiler's
    own error count and a copied package never lists one problem as
    two.
    """
    rows = []
    seen = set()
    cur = None

    def _keep():
        key = (cur.get("sev"), cur.get("line", 0), cur.get("message", ""))
        if key not in seen:
            seen.add(key)
            rows.append(cur)

    for raw in str(report_text or "").split("\n"):
        m = _REPORT_ROW_RE.match(raw)
        if m:
            if cur:
                _keep()
            cur = {"sev": "WARN" if m.group(1).startswith("WARN") else "ERROR",
                    "line": int(m.group(2)) if m.group(2) else 0,
                    "message": m.group(3).strip()}
            continue
        f = _REPORT_FIX_RE.match(raw)
        if f and cur and not cur.get("fix"):
            cur["fix"] = f.group(1).strip()
            continue
        # a line that is neither a new row nor a hint closes the row
        if cur and raw.strip() and not raw.startswith("      "):
            _keep()
            cur = None
    if cur:
        _keep()
    return rows[:limit]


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


def safe_budget_json(value, budget: int) -> str:
    """(2026.12.21-5) Serialize `value` into at most `budget` bytes of
    VALID JSON - the storage writer for anything big that must come back.

    `json.dumps(x)[:N]` was BUG 3's cause: a payload over the budget was
    sliced mid-escape, the parse on read failed, and the whole record read
    as empty while the work it described had really run. This serializer
    trims instead of slicing: a steps-shaped object drops read-op `data`
    payloads first (op/state/detail survive - what a relay needs to decide
    the next round), then clips the longest detail strings, and only a
    non-steps object falls back to a parseable {"trimmed": ...} stub. The
    output always parses; nothing is cut mid-escape.
    """
    def _dumps(v):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))

    try:
        s = _dumps(value)
        if len(s) <= budget:
            return s
    except Exception:
        return "{}"
    work = value if isinstance(value, dict) else {}
    steps = work.get("steps")
    if isinstance(steps, list):
        trimmed = []
        for st in steps:
            if isinstance(st, dict) and "data" in st:
                st = dict(st)
                st["data"] = ("(trimmed for storage - re-fetch with a "
                              "query/inspect step or the round_report door)")
                st["dataTrimmed"] = True
            trimmed.append(st)
        probe = dict(work)
        probe["steps"] = trimmed
        try:
            s = _dumps(probe)
            if len(s) <= budget:
                return s
        except Exception:
            pass
        # pass 2: clip EVERY detail to the per-step share of the budget,
        # in one shot - a worst-first hunt with a share bigger than the
        # strings themselves would loop without ever shrinking
        per_cap = max(160, (budget // max(1, len(trimmed))) - 600)
        for st in trimmed:
            if isinstance(st, dict) and isinstance(st.get("detail"), str) \
                    and len(st["detail"]) > per_cap:
                st["detail"] = st["detail"][:per_cap] + " …(trimmed for storage)"
        try:
            s = _dumps(probe)
            if len(s) <= budget:
                return s
        except Exception:
            pass
        # still too big (a huge number of steps): a HONEST parseable stub
        # - never a mid-escape slice that reads back as empty (BUG 3).
        # Shrink the carried rows until the stub fits; the LAST resort is
        # the bare note, which always parses.
        note = (f"the full report carried {len(steps)} step(s) and "
                "outgrew storage after trimming; the sidecar file under "
                "session_reports/ holds every row")
        for keep in range(len(trimmed), -1, -1):
            try:
                cand = json.dumps(
                    {"format": (work.get("format") or ""), "partial": True,
                     "trimmed": True, "note": note,
                     "steps": trimmed[:keep]},
                    ensure_ascii=False)
            except Exception:
                continue
            if len(cand) <= budget:
                return cand
        return json.dumps({"partial": True, "trimmed": True, "note": note},
                          ensure_ascii=False)[:budget]
    try:
        s = _dumps(work)
        if len(s) <= budget:
            return s
        return json.dumps({"trimmed": True, "note": s[:budget - 80]},
                          ensure_ascii=False)
    except Exception:
        return "{}"


def safe_budget_list(value, budget: int) -> str:
    """(2026.12.23-6) Serialize a LIST into at most `budget` bytes of valid
    JSON that is ALWAYS AN ARRAY - the storage writer for answers_json.

    Why this exists: safe_budget_json's non-dict fallback returns "{}",
    and a truthy non-array answers object reached the runner's ledger,
    where `.find is not a function` killed the paint (48b-plan-ledger).
    This variant keeps the list contract the reader relies on:

      * a list that fits is serialized whole;
      * a list that does not fit gets its long strings clipped first
        (about 8000 chars each, marked '…[trimmed]'), so whole entries
        survive;
      * still too big: OLDEST entries are dropped, the NEWEST kept - the
        answers the relay still needs are the late ones;
      * non-list input, or nothing that fits, serializes as "[]".

    The output always parses and is always a JSON array, never an object.
    """
    def _dumps(v):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))

    if not isinstance(value, list):
        return "[]"
    try:
        s = _dumps(value)
        if len(s) <= budget:
            return s
    except Exception:
        return "[]"

    def _clip(v, cap):
        if isinstance(v, str) and len(v) > cap:
            return v[:cap] + " …[trimmed]"
        if isinstance(v, list):
            return [_clip(x, cap) for x in v]
        if isinstance(v, dict):
            return {k: _clip(x, cap) for k, x in v.items()}
        return v

    # pass 1: clip the long strings inside entries, keep every entry
    for cap in (8000, 1600, 400):
        try:
            s = _dumps([_clip(e, cap) for e in value])
            if len(s) <= budget:
                return s
        except Exception:
            break
    # pass 2: drop the OLDEST entries until it fits - newest survive
    work = list(value)
    for keep in range(len(work) - 1, 0, -1):
        try:
            s = _dumps(work[-keep:])
        except Exception:
            continue
        if len(s) <= budget:
            return s
    return "[]"



def now_hhmm() -> str:
    return datetime.datetime.now().strftime("%H:%M")



def safe_slug(val: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (val or "").strip().lower()).strip("_")
    return cleaned or f"design_{uuid.uuid4().hex[:6]}"
