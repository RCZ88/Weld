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


# ======================================================================
# (2026.12.20-7) SCOPED PALETTE LOCKS - the armor-bleed fix.
#
# The operator's observed failure: the standing art direction locked a
# 12-colour Stratum 1 Dam Keeper ARMOUR palette onto
# STRATA/Weapons/... VFX banks, whose 14 weapon-specific hexes then read
# as palette violations in every repair round. A palette is now scoped:
#
#   - BY FOLDER: an inner scope's palette section REPLACES an outer
#     scope's palette (innermost wins) - other rules still layer.
#   - BY ASSET KIND: a palette section applies to the GEOMETRY tracks
#     (model/prop/texture/structure/flora) by default. Emissive banks
#     (vfx/sfx) are OUT unless the lock says so explicitly - with one of:
#       `palette applies to: model, vfx`      (opt-in per kind)
#       `VFX PALETTE:` / `EMISSIVE PALETTE:`   (a bank-specific section)
#     and any kind can opt out:
#       `palette off for: vfx, sfx`
# ======================================================================

_HEX_LINE_RE = re.compile(r"#[0-9a-fA-F]{6}\b")
_APPLIES_RE = re.compile(r"^\s*palette\s+applies\s+to\s*:\s*(.+)$", re.I)
_OFF_RE = re.compile(r"^\s*palette\s+off\s+for\s*:\s*(.+)$", re.I)
_BANK_PAL_HEAD_RE = re.compile(r"^\s*(?:the\s+)?(?:vfx|fx|emissive|bank)\s+palette\b", re.I)
_PAL_HEAD_RE = re.compile(r"^\s*(?:the\s+)?palette\b", re.I)
_STOP_LINE = "use no colour outside this list"

_GEOMETRY_KINDS = frozenset({"model", "prop", "texture", "structure", "flora"})
_BANK_KINDS = frozenset({"vfx", "sfx"})

_KIND_ALIASES = {
    "models": "model", "armor": "model", "armour": "model", "props": "prop",
    "design": "prop", "textures": "texture", "structures": "structure",
    "buildings": "structure", "floras": "flora", "bank": "vfx",
    "banks": "vfx", "vfxbank": "vfx", "fx": "vfx", "soundbank": "sfx",
    "audio": "sfx", "cues": "sfx", "effects": "vfx", "emissive": "vfx",
}


def _norm_kinds(csv: str) -> set:
    out = set()
    for word in re.split(r"[,\s]+", csv or ""):
        w = word.strip().strip(".").lower()
        if not w:
            continue
        if w in ("all", "everything", "*"):
            out |= _GEOMETRY_KINDS | _BANK_KINDS
            continue
        out.add(_KIND_ALIASES.get(w, w))
    return out


def split_palette_sections(body: str) -> list:
    """The lock body as [(start_idx, lines, applies, off, bank_scoped)].

    A palette SECTION is a maximal run of palette-carrying lines: hex
    lines, `Palette:` heads, named-palette table rows, the stop line.
    `applies` (set or None) and `off` (set) come from the section's own
    markers; `bank_scoped` is True for a `VFX PALETTE:`-style head.
    """
    lines = (body or "").splitlines()
    sections, cur = [], None
    for i, ln in enumerate(lines):
        low = ln.strip().lower()
        is_pal = bool(_HEX_LINE_RE.search(ln)) or bool(_PAL_HEAD_RE.match(ln)) \
            or _STOP_LINE in low
        if is_pal:
            if cur is None:
                cur = {"start": i, "lines": []}
            cur["lines"].append(ln)
            m = _APPLIES_RE.match(ln)
            if m:
                cur["applies"] = _norm_kinds(m.group(1))
            m = _OFF_RE.match(ln)
            if m:
                cur["off"] = _norm_kinds(m.group(1))
            if _BANK_PAL_HEAD_RE.match(ln):
                cur["bank_scoped"] = True
        elif cur is not None:
            # a short indented continuation (the palette table's rows are
            # hex lines already; allow one blank line inside a section)
            if not low and lines[i + 1:i + 2] and _HEX_LINE_RE.search(lines[i + 1]):
                cur["lines"].append(ln)
                continue
            sections.append(cur)
            cur = None
    if cur is not None:
        sections.append(cur)
    for s in sections:
        s.setdefault("applies", None)
        s.setdefault("off", set())
        s.setdefault("bank_scoped", False)
    return sections


def has_palette(body: str) -> bool:
    return bool(split_palette_sections(body))


def strip_palette_sections(body: str) -> str:
    """The lock body with every palette section removed (rule lines only)."""
    lines = (body or "").splitlines()
    drop = set()
    for s in split_palette_sections(body):
        drop.update(range(s["start"], s["start"] + len(s["lines"])))
    return "\n".join(l for i, l in enumerate(lines) if i not in drop)


def _section_applies_to(s: dict, kind: str) -> bool:
    """Does one palette section bind THIS kind of asset?"""
    if kind in s.get("off", set()):
        return False
    if s.get("applies") is not None:
        return kind in s["applies"]
    if s.get("bank_scoped"):
        return kind in _BANK_KINDS
    # DEFAULT: a bare palette is the geometry/world palette - it does NOT
    # force itself onto emissive banks (the armor-bleed fix).
    return kind in _GEOMETRY_KINDS


def lock_body_for_kind(body: str, kind: str) -> tuple:
    """(filtered_body, dropped_note). The standing art direction rendered
    for ONE asset kind: palette sections that do not bind this kind drop
    out, and `dropped_note` says so in one line (so the model is told the
    palette is deliberately absent, not forgotten).

    `palette applies to:` / `palette off for:` are BODY-LEVEL directives -
    wherever they sit in the lock (before, between or after the hex
    lines), they scope EVERY palette section in that body. A section's own
    `VFX PALETTE:`-style head still marks it bank-specific."""
    kind = (kind or "").lower()
    if not (body or "").strip():
        return body, ""
    sections = split_palette_sections(body)
    if not sections:
        return body, ""
    # the body-level markers apply to every section
    applies = off = None
    for line in body.splitlines():
        m = _APPLIES_RE.match(line)
        if m:
            applies = _norm_kinds(m.group(1))
        m = _OFF_RE.match(line)
        if m:
            off = _norm_kinds(m.group(1))
    drop_ranges = []
    for s in sections:
        # PRECEDENCE, general -> specific:
        #   the default scope -> the body-level `applies to:`/`off for:`
        #   -> the section's own marker lines
        binds = _section_applies_to(s, kind)
        if off is not None and kind in off:
            binds = False
        if applies is not None:
            binds = kind in applies
        if s.get("applies") is not None:
            binds = kind in s["applies"]          # a section's own marker wins
        if binds and kind in s.get("off", set()):
            binds = False
        if not binds:
            drop_ranges.append((s["start"], s["start"] + len(s["lines"])))
    if not drop_ranges:
        return body, ""
    lines = body.splitlines()
    drop = set()
    for a, b in drop_ranges:
        drop.update(range(a, b))
    out = "\n".join(l for i, l in enumerate(lines) if i not in drop)
    note = ("  (the palette above this line is not forced on this "
            f"{kind} asset - emissive banks keep their own colours. Add "
            "`palette applies to: vfx` to the standing art direction to "
            "constrain banks.)" if kind in _BANK_KINDS else
            "  (a palette section that names other asset kinds was left "
            "out of this round's lock.)")
    return out.rstrip(), note


def layer_lock_texts(bodies: list) -> str:
    """Join scope bodies GENERAL -> SPECIFIC with INNERMOST-PALETTE-WINS.

    Every scope's RULES layer; only the palette REPLACES - a Weapons
    folder that declares its own palette is not also bound to the
    project-root armour palette. (2026.12.20-7)
    """
    bodies = [b for b in (bodies or []) if (b or "").strip()]
    if not bodies:
        return ""
    owner = None
    for b in reversed(bodies):
        if has_palette(b):
            owner = b
            break
    if owner is None:
        return "\n\n".join(bodies)
    parts = [strip_palette_sections(b) if b != owner else b for b in bodies]
    return "\n\n".join(p.rstrip() for p in parts if p.strip())
