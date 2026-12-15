"""Reading design text: extraction, splitting, tracks, folders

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


# ======================================================================
# REAL DESIGNBRIDGE BRIDGE
# ----------------------------------------------------------------------
# Everything below delegates to designbridge.py - the actual compiler,
# verifier and exporter. Studio never invents geometry, never fabricates a
# report and never synthesises a placeholder box: if designbridge cannot
# build it, the commit is honestly marked FAIL and the real diagnostics are
# shown. This is the whole point of the tool, so there is no fallback that
# quietly makes a broken design look fine.
# ======================================================================

SENTINEL_RE = re.compile(r"<<<\s*DESIGN\b(.*?)(?:>>>|$)", re.S | re.I)


FENCE_RE = re.compile(r"```[ \t]*[A-Za-z0-9_+-]*[ \t]*\r?\n(.*?)(?:\r?\n[ \t]*```|$)", re.S)


MARKER_RE = re.compile(r"(?:^|\n)[ \t]*(?:BEGIN[_ ]DESIGN|DESIGN[_ ]START)[ \t]*\r?\n(.*?)"
                       r"(?:\n[ \t]*(?:END[_ ]DESIGN|DESIGN[_ ]END)|$)", re.S | re.I)



# A document always opens with one of these, so the body can be recovered
# from a reply that has no delimiters at all. (2026.12.6-2) The list now
# knows EVERY track's declaration - a fenceless paste of a structure, a
# flora, a sound bank or a vfx bank used to fall through the carver and
# arrive at the compiler wrapped in the model's closing prose, which
# read as syntax errors. One extraction grammar, all tracks, no
# door-dependent behaviour.
TOP_KEYWORDS = ("model", "texture", "design", "structure", "flora",
                "soundbank", "vfxbank")


# Every statement the five grammars allow. Used to decide where the source
# stops and the model's closing prose begins.
BODY_KEYWORDS = (
    "model", "texture", "design", "bone", "box", "animation", "key", "event",
    "fx", "sfx", "note", "soundbank", "vfxbank", "vfx",
    "cyl", "tube", "sphere", "cone", "pyramid", "wedge", "hexagon", "ngon",
    "prism", "dome", "socket", "spin", "shake",
    "profile", "solid", "assembly", "part", "fill", "noise", "gradient",
    "brick", "planks", "checker", "stripes", "scatter", "veins", "dither",
    "bevel", "outline", "path", "slot", "hole", "circle", "ellipse", "rect",
    "ngon", "poly",
    # the structure grammar's statements (same list CLEAN_STATEMENTS has)
    "structure", "zone", "material", "place", "room", "door", "window",
    "colonnade", "stairs", "collapse", "rubble", "damage", "clear",
    # the flora grammar's statements
    "flora", "trunk", "root", "branch", "canopy", "moss", "vine",
    "float", "lobe",
)



def _looks_like_source(block: str) -> bool:
    for raw in block.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        return line.split()[0].lower().strip('"') in TOP_KEYWORDS
    return False



def _carve_bare_source(text: str) -> str:
    """Recover the document from a reply with no delimiters.

    Starts at the first top-level keyword and keeps going while the lines
    still look like statements, so a trailing "Hope that helps!" is dropped
    without taking any of the source with it.
    """
    lines = text.splitlines()
    start = None
    for i, raw in enumerate(lines):
        line = raw.strip()
        if line and line.split()[0].lower().strip('"') in TOP_KEYWORDS:
            start = i
            break
    if start is None:
        return ""
    out, misses = [], 0
    for raw in lines[start:]:
        line = raw.strip()
        if not line:
            out.append(raw)
            continue
        head = line.split()[0].lower().strip('",')
        if line.startswith("#") or line.startswith("//") or head in BODY_KEYWORDS:
            out.append(raw)
            misses = 0
        else:
            # Two non-statement lines in a row means the prose has resumed.
            misses += 1
            if misses >= 2:
                break
            out.append(raw)
    while out and not out[-1].strip():
        out.pop()
    if misses:
        while out and out[-1].strip() and out[-1].strip().split()[0].lower().strip('",') not in BODY_KEYWORDS \
                and not out[-1].strip().startswith(("#", "//")):
            out.pop()
    return "\n".join(out)



def strip_sentinels(text: str) -> str:
    """Pull the design document out of whatever the model actually sent.

    The old build demanded <<<DESIGN ... >>>. Models routinely swallow those
    angle brackets, emit an empty "<<>>", or drop the closing marker, which
    left nothing to compile. So no single delimiter is trusted: this tries a
    fenced block, then the legacy sentinels, then BEGIN/END markers, and
    finally recovers bare source sitting in open prose. A reply only has to
    contain the document somewhere.
    """
    if not text:
        return ""
    raw = text.replace("\r\n", "\n")

    candidates = []
    for m in FENCE_RE.finditer(raw):
        candidates.append(m.group(1))
    for m in SENTINEL_RE.finditer(raw):
        candidates.append(m.group(1))
    for m in MARKER_RE.finditer(raw):
        candidates.append(m.group(1))

    for block in candidates:
        # A fenced block may itself hold the legacy sentinels.
        inner = SENTINEL_RE.search(block)
        if inner:
            block = inner.group(1)
        block = block.strip("\n")
        if _is_source(block):
            return block.rstrip() + "\n"

    if _looks_like_source(raw):
        return raw.strip("\n").rstrip() + "\n"

    carved = _carve_bare_source(raw)
    if carved:
        return carved.rstrip() + "\n"

    # Nothing recognisable. Hand back the stripped text so the compiler can
    # report a real syntax error against what the model actually said.
    for block in candidates:
        if block.strip():
            return block.strip("\n").rstrip() + "\n"
    return raw.strip()



_DOC_START_RE = re.compile(
    r"^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\s+[\"\w]")


_DOC_NAME_RE = re.compile(
    r"^(?:model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\s+\"?([A-Za-z0-9_\-]+)\"?")



def _is_source(block: str) -> bool:
    """designbridge's own sniffer does not know the structure track, so the
    splitter asks this instead: does any line open a document?"""
    for raw in (block or "").splitlines():
        if _DOC_START_RE.match(raw.strip()):
            return True
    return _looks_like_source(block)



def document_name(dsl: str) -> str:
    """The name the document gives itself, which is the only name that counts."""
    for raw in (dsl or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = _DOC_NAME_RE.match(line)
        return m.group(1) if m else ""
    return ""



CLEAN_STATEMENTS = frozenset(BODY_KEYWORDS) | {
    # the structure grammar's statements
    "structure", "zone", "material", "place", "room", "door", "window",
    "colonnade", "stairs", "collapse", "rubble", "damage", "clear",
    # model extras
    "sfx", "light",
    # the banks' own statements ride along in BODY_KEYWORDS now
    "soundbank", "vfxbank", "vfx", "fx", "note",
}


def clean_dsl_text(text: str) -> tuple:
    """Keep ONLY the DSL, drop the prose around it.

    A pasted .txt round carries the AI's chatter - "Here are the 4 models",
    "1. tower - the keep", closing pleasantries - and when it rides the
    document the compiler reads it as broken statements. This keeps one
    document's real lines (declarations, statements, comments, blanks) and
    drops everything whose first word is not one of ours. Returns
    (clean_text, dropped_line_count); the caller SAYS how much it dropped.
    """
    kept, dropped = [], 0
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            kept.append(raw)
            continue
        head = line.split()[0].lower().strip('",').rstrip(":")
        if head in CLEAN_STATEMENTS or head in TOP_KEYWORDS:
            kept.append(raw)
        else:
            dropped += 1
    while kept and not kept[-1].strip():
        kept.pop()
    return "\n".join(kept), dropped


def split_documents(text: str) -> list:
    """Cut one pasted blob into the separate documents it holds.

    A session with a text AI produces several documents at once - six props in
    one answer, or three takes on the same mob - and pasting them back one at a
    time is the slowest part of the loop. Fenced blocks are preferred because
    that is what the output contract asks for; failing that, each top-level
    declaration (`model x`, `design y`, `texture z`) starts a new document, so
    a bare run of documents still separates correctly.
    """
    text = (text or "").replace("\r\n", "\n")
    if not text.strip():
        return []

    docs = []
    fenced = re.findall(r"```[a-zA-Z0-9_\-]*\n(.*?)```", text, re.S)
    for block in fenced:
        inner = SENTINEL_RE.search(block)
        if inner:
            block = inner.group(1)
        if _is_source(block):
            docs.append(block.strip("\n").rstrip())
    if docs:
        return docs

    # No fences. Legacy sentinels next, then raw declarations.
    sent = re.findall(r"<<<\s*DESIGN.*?>>>(.*?)<<<\s*/?\s*DESIGN\s*>>>", text, re.S)
    for block in sent:
        if _is_source(block):
            docs.append(block.strip("\n").rstrip())
    if docs:
        return docs

    current = []
    for raw in text.split("\n"):
        if _DOC_START_RE.match(raw.strip()) and current and any(l.strip() for l in current):
            docs.append("\n".join(current).strip("\n").rstrip())
            current = [raw]
        else:
            current.append(raw)
    if current and any(l.strip() for l in current):
        docs.append("\n".join(current).strip("\n").rstrip())
    return [d for d in docs if _is_source(d)]



TRACK_KINDS = ("model", "prop", "texture", "structure", "flora", "sfx", "vfx")



TRACK_ICONS = {
    "model": "view_in_ar",
    "prop": "precision_manufacturing",
    "texture": "texture",
    "structure": "domain",
    "flora": "park",
    "sfx": "graphic_eq",
    "vfx": "flare",
    "auto": "auto_awesome",
}



# The grammar names its track with the first keyword of the document, and the
# prop grammar spells that keyword `design`, not `prop` - so the map is not
# the identity it looks like it should be.
_KIND_DECL_RE = re.compile(r"^(model|prop|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx)\b")


_DECL_TO_KIND = {"model": "model", "prop": "prop", "texture": "texture",
                 "design": "prop", "structure": "structure", "flora": "flora",
                 "soundbank": "sfx", "sfx": "sfx",
                 "vfxbank": "vfx", "vfx": "vfx"}



_KIND_HINTS = {
    "texture": ("texture", "tileable", "seamless", "albedo", "swatch", "pattern",
                "wallpaper", "fabric", "noise", "gradient", "decal", "tile"),
    "prop": ("prop", "lathe", "turned", "revolve", "sweep", "profile", "vase",
             "bottle", "barrel", "pillar", "column", "goblet", "cup", "bollard",
             "canister", "flask", "spindle", "finial"),
    "model": ("character", "creature", "rig", "rigged", "bone", "skeleton",
              "animation", "walk cycle", "vehicle", "robot", "mech", "humanoid",
              "voxel", "blockout", "weapon", "turret", "drone"),
    "vfx": ("vfx", "effect", "effects", "particle", "particles", "explosion",
            "shockwave", "spark", "sparks", "smoke", "flash", "muzzle flash",
            "aura", "beam", "debris", "trail", "burst"),
    "structure": ("building", "structure", "ruin", "ruins", "hall", "tower",
                  "bunker", "bridge", "room", "architecture", "wall section",
                  "foundry hall", "shrine", "outpost", "station", "aqueduct",
                  "jigsaw", "wfc", "floorplan", "colonnade"),
    # Flora is its own track, never a size question: trees, plants and
    # everything that grows compile here at any scale, so a big tree is
    # NOT routed to the grid architecture system.
    "flora": ("tree", "trees", "flora", "plant", "bush", "shrub", "mangrove",
              "cedar", "oak", "pine", "banyan", "willow", "palm", "fern",
              "roots", "canopy", "sapling", "grove", "forest", "vine",
              "mushroom", "coral", "kelp", "foliage", "trunk"),
}



# ----------------------------------------------------------------------
# Reading the AI's OWN commentary out of a pasted answer.
#
# The output contract asks for '## <asset name>' headers, one short line
# per asset, optional 'deviations:' notes and - when the AI signs its
# work - a {"signature": {...}} object. None of that is part of any
# document, so before this it evaporated on filing: the revision said
# "Intake 3 of 4" no matter what the model actually said about its work,
# and a signed answer left no trace of who signed it.
# ----------------------------------------------------------------------

def parse_ai_signature(text: str):
    """The {"signature": {...}} object from a pasted answer, if any.

    Fenced or bare, anywhere in the text; one level of nesting is enough
    for the shape the contract teaches. Unknown fields ride along as-is
    (a source can say anything about itself).
    """
    for m in re.finditer(r"\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}", text or "", re.S):
        try:
            obj = json.loads(m.group(0))
        except Exception:
            continue
        if isinstance(obj, dict) and isinstance(obj.get("signature"), dict):
            sig = obj["signature"]
            if not (sig.get("by") or sig.get("model") or sig.get("note")):
                continue
            return {k: (v if isinstance(v, (str, int, float)) else str(v))
                    for k, v in sig.items() if v is not None}
    return None


def parse_asset_notes(text: str) -> dict:
    """{'<asset name>': note} from the '## name' headers and their lines.

    The first short prose line under a header is the summary the output
    contract asks for; 'deviations:' lines append to it. Fenced document
    bodies are skipped - they are the assets, not the commentary.
    """
    out, cur, in_fence = {}, None, False
    for raw in (text or "").replace("\r\n", "\n").split("\n"):
        s = raw.strip()
        if s.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = re.match(r"^#{1,4}\s+(.+?)\s*$", s)
        if m:
            cur = m.group(1).strip()
            out.setdefault(cur.lower(), "")
            continue
        if not s or not cur:
            continue
        low = s.lower()
        if low.startswith("deviations"):
            note = s.split(":", 1)[-1].strip()
            prev = out.get(cur.lower(), "")
            out[cur.lower()] = (prev + " " if prev else "") + "deviations: " + note
            continue
        if out.get(cur.lower()):
            continue
        # Not a summary: grammar lines, fences of other kinds, huge blobs.
        first = s.split()[0].lower().strip('"\'')
        if len(s) > 240 or first in TOP_KEYWORDS or first in BODY_KEYWORDS:
            continue
        out[cur.lower()] = s
    return {k: v for k, v in out.items() if v}


def normalize_folder(folder) -> str:
    """One canonical spelling for a folder path.

    A folder is only the slash-separated path its assets carry, so two
    spellings of the same path - `STRATA / foundry` and `STRATA/foundry` -
    would otherwise show up as two different folders holding half the assets
    each. Segments are trimmed and rejoined on a bare slash.
    """
    segs = [seg.strip() for seg in str(folder or "").split("/")]
    return "/".join(seg for seg in segs if seg)



# (2026.12.6-6) THE SIGNATURE FALLBACK. The declaration on the first real
# line is still the law; but an AI reply that puts prose, a fence marker or
# an output-contract header before the document left AUTO resolving to the
# model grammar for a structure that compiled fine - the worst kind of
# mismatch, because everything worked and only the prompt was wrong. When no
# declaration is found, the document's own statement shapes decide. Only
# line-initial statements count, so prose mentioning "a trunk" never routes
# a model to flora.
_KIND_SIGNATURES = (
    ("structure", re.compile(r"^(?:fill|place|room|zone|structure|ground_extend)\b")),
    ("flora", re.compile(r"^(?:trunk|root|branch|canopy|moss|vine|shelf|needles|frond|float)\b")),
    ("model", re.compile(r"^(?:box|bone|pivot|clip|attach|group)\b")),
    ("prop", re.compile(r"^(?:solid|profile|extrude|revolve|loft|hole)\b")),
    ("texture", re.compile(r"^(?:layer|texture|tile)\b")),
    ("sfx", re.compile(r"^(?:sfx|cue)\b")),
    ("vfx", re.compile(r"^(?:vfx|effect)\b")),
)



def detect_kind_from_source(dsl: str) -> str:
    """Read the kind straight off the document's own declaration.

    The grammar names its own track on the first real line - `model stalker {`
    - so an AUTO asset never has to be told what it is; the source already
    says. Comments and blank lines are skipped. When the document carries no
    declaration at all, the statement signature decides (see
    _KIND_SIGNATURES) - still from the document, never from guesswork about
    the brief.
    """
    kind, _rule = explain_kind_detection(dsl)
    return kind



def explain_kind_detection(dsl: str) -> tuple:
    """(kind, rule) where rule is 'declaration' | 'signature' | ''.

    'declaration' means the first real line named its track; 'signature'
    means no declaration existed and the statement shapes decided; '' means
    the document says nothing recognizable. Callers surface the rule so an
    operator can see WHY a type was picked and override it if the system
    got it wrong - the warning is always preferable to the silent guess.
    """
    body = (dsl or "").replace("\r\n", "\n")
    # The declaration pass: the first line that is not blank or a comment.
    for raw in body.split("\n"):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        m = _KIND_DECL_RE.match(line)
        if m:
            return _DECL_TO_KIND.get(m.group(1), ""), "declaration"
        break                     # a real first line with no declaration
    # The signature pass: count line-initial statements, most specific
    # grammar first (a structure's `zone`/`fill` vocabulary is unique; a
    # model's `box`/`bone` is second). Two hits of one signature beats one
    # of another, so a mostly-structure document with one stray word stays
    # a structure.
    scores = {}
    for raw in body.split("\n"):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        for kind, rx in _KIND_SIGNATURES:
            if rx.match(line):
                scores[kind] = scores.get(kind, 0) + 1
    if scores:
        best = max(scores.items(), key=lambda kv: (kv[1], -_SIGNATURE_ORDER.index(kv[0])))
        if best[1] >= 1:
            return best[0], "signature"
    return "", ""


_SIGNATURE_ORDER = [k for k, _rx in _KIND_SIGNATURES]



def guess_kind_from_text(text: str) -> str:
    """Guess a track from a brief, for an AUTO asset with no source yet."""
    t = (text or "").lower()
    best, score = "", 0
    for kind, words in _KIND_HINTS.items():
        hits = sum(1 for w in words if w in t)
        if hits > score:
            best, score = kind, hits
    return best



def resolve_kind(track: str, dsl: str = "", text: str = "") -> tuple:
    """(kind, was_auto). A fixed track is obeyed; AUTO reads the source first."""
    track = (track or "model").lower()
    if track in TRACK_KINDS:
        return track, False
    kind = detect_kind_from_source(dsl) or guess_kind_from_text(text) or "model"
    return kind, True
