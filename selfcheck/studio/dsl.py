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

# (2026.12.20-7) THE STRICT DOCUMENT-KEYWORD LAW. A document opens with one
# of SEVEN keywords and nothing else:
#   model design texture structure flora soundbank vfxbank
# The operator's observed failure: an LLM wrote four weapons with `prop`
# headers, the old splitter happily typed them "prop" and - worse - read
# every one's NAME as "prop" (the name regex never knew the word), so the
# four weapons collided into one asset-shaped nothing. `prop`/`props` are
# now REJECTED LOUDLY (a system row naming the line and the fix), never
# silently dropped, never mis-named. Weapons and models open with
# `model`; the props track opens with `design`.
VALID_DOC_KEYWORDS = ("model", "design", "texture", "structure", "flora",
                      "soundbank", "vfxbank")
# Legacy spellings that still OPEN a bank (they map to the soundbank/vfxbank
# grammars; removing them would silently break shipped banks):
_BANK_ALIAS_KEYWORDS = ("fx", "sfx", "vfx")
# Header words that are now hard ERRORS, with their fix:
_REJECTED_KEYWORDS = {
    "prop": "weapons and models open with `model`; the props track opens with `design`",
    "props": "weapons and models open with `model`; the props track opens with `design`",
}

FENCE_RE = re.compile(r"```[ \t]*[A-Za-z0-9_+-]*[ \t]*\r?\n(.*?)(?:\r?\n[ \t]*```|$)", re.S)

# (2026.12.16-5) A fence whose first line IS the declaration: the old
# FENCE_RE treats everything before the newline as a language tag, so
# ```vfxbank foundry_fx example=press  never matched (the tag pattern
# stops at the first space) and the declaration line was LOST - the bank
# arrived as bare fx statements with no name and no example. This
# pattern captures the first line; when it names its track it IS the
# document's opening line and rides along with the body.
FENCE_FULL_RE = re.compile(r"```[ \t]*([^\n]*)\r?\n(.*?)\r?\n[ \t]*```", re.S)

# The words that can OPEN a document. Used to decide whether a fence's
# first line is a declaration (keep it) or a language tag (drop it), and
# where a fenceless carve should start - a DECLARATION beats a statement.
_DECL_KEYWORDS = VALID_DOC_KEYWORDS + _BANK_ALIAS_KEYWORDS


MARKER_RE = re.compile(r"(?:^|\n)[ \t]*(?:BEGIN[_ ]DESIGN|DESIGN[_ ]START)[ \t]*\r?\n(.*?)"
                       r"(?:\n[ \t]*(?:END[_ ]DESIGN|DESIGN[_ ]END)|$)", re.S | re.I)



# A document always opens with one of these, so the body can be recovered
# from a reply that has no delimiters at all. (2026.12.6-2) The list now
# knows EVERY track's declaration - a fenceless paste of a structure, a
# flora, a sound bank or a vfx bank used to fall through the carver and
# arrive at the compiler wrapped in the model's closing prose, which
# read as syntax errors. One extraction grammar, all tracks, no
# door-dependent behaviour. (2026.12.16-5) `fx` joins the list: an AI
# that answers with bare `fx <name> <kind>` lines and no vfxbank
# declaration is still a vfx bank, and used to fall through to the model
# grammar as "unknown statement 'fx'".
TOP_KEYWORDS = VALID_DOC_KEYWORDS + _BANK_ALIAS_KEYWORDS


# Every statement the five grammars allow. Used to decide where the source
# stops and the model's closing prose begins.
BODY_KEYWORDS = (
    "model", "texture", "design", "bone", "box", "animation", "key", "event",
    "fx", "sfx", "note", "soundbank", "vfxbank", "vfx",
    # (2026.12.16-7) the banks' new statements: showcase (which rig a bank
    # plays on) and group/layer (compound cues). Without them the cleaner
    # treated a bank's own lines as prose and DROPPED them on intake.
    "showcase", "group", "layer", "example",
    "cyl", "tube", "sphere", "cone", "pyramid", "wedge", "hexagon", "ngon",
    "prism", "dome", "socket", "spin", "shake",
    "profile", "solid", "assembly", "part", "fill", "noise", "gradient",
    "brick", "planks", "checker", "stripes", "scatter", "veins", "dither",
    "bevel", "outline", "path", "slot", "hole", "circle", "ellipse", "rect",
    "ngon", "poly",
    # the structure grammar's statements (same list CLEAN_STATEMENTS has)
    "structure", "zone", "material", "place", "room", "door", "window",
    "colonnade", "stairs", "collapse", "rubble", "damage", "clear",
    # the flora grammar's statements. (2026.12.19) shelf/needles/frond join
    # the list: the cleaner treated a non-indented part head as prose and
    # DROPPED it on intake, beheading every mushroom shelf and palm frond.
    "flora", "trunk", "root", "branch", "canopy", "moss", "vine",
    "float", "lobe", "shelf", "needles", "frond",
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
    without taking any of the source with it. (2026.12.16-5) A DECLARATION
    line (model x, soundbank y) is preferred as the start over a bare
    statement (fx ... / sfx ...): a fenced bank whose fence line was not
    recognized used to make the carve start INSIDE the document, eating
    the declaration, the name and the example= with it.

    (2026.12.19-5) THE CARVE IS KIND-AWARE. Once the opening declaration
    names a bank, the v2 statements (effect/emit/spawn/... and
    cue/osc/filter/...) are statements, not prose; and an INDENTED line is
    a child in every STRATA grammar, so it never ends the block. The old
    carve ended a bare v2 bank at its first `effect` line - two unknown
    heads in a row read as resumed prose - and handed the compiler a
    beheaded document.
    """
    lines = text.splitlines()
    start = None
    for i, raw in enumerate(lines):
        line = raw.strip()
        if not line or line.startswith(("```", "#", "//")):
            continue
        head = line.split()[0].lower().strip('"')
        if head in _DECL_KEYWORDS and not line.startswith("```"):
            start = i
            break
    if start is None:
        for i, raw in enumerate(lines):
            line = raw.strip()
            if line and line.split()[0].lower().strip('"') in TOP_KEYWORDS:
                start = i
                break
    if start is None:
        return ""
    # the block's own kind decides which vocabulary continues it
    first = lines[start].strip()
    kind = ""
    m = _KIND_DECL_RE.match(first)
    if m:
        kind = _DECL_TO_KIND.get(m.group(1).lower(), "")
    vocab = frozenset(BODY_KEYWORDS)
    if kind in ("vfx", "sfx"):
        vocab = vocab | _BANK_BODY_KEYWORDS

    def _stmt(raw):
        s = raw.strip()
        if not s or s.startswith(("```", "#", "//")):
            return True
        head = s.split()[0].lower().strip('",').rstrip(":").split("=")[0]
        return head in vocab

    out, misses = [], 0
    for raw in lines[start:]:
        if not raw.strip():
            out.append(raw)
            continue
        if raw[:1] in (" ", "\t"):
            out.append(raw)          # a child, never prose
            misses = 0
            continue
        if _stmt(raw):
            out.append(raw)
            misses = 0
        else:
            # Two column-0 non-statements in a row means the prose has
            # resumed; ONE rides as grace (it may be next year's keyword).
            misses += 1
            out.append(raw)
            if misses >= 2:
                break
    while out and not out[-1].strip():
        out.pop()
    while out and out[-1].strip() and not _stmt(out[-1]) \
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
    for m in FENCE_FULL_RE.finditer(raw):
        first, body = (m.group(1) or "").strip(), (m.group(2) or "")
        # A first line that names its track is the DECLARATION, not a tag -
        # it belongs to the document ("```model press" carries "model press").
        # (2026.12.19) But a BARE keyword ("```flora") is just the language
        # tag: the document's real header is the first line of the body, and
        # prepending the tag put a stray bare `flora` line above the real
        # `flora <name> size=...` header, which broke the name read. Only a
        # fence line that NAMES the document (keyword + a second word)
        # rides along.
        fw = first.split()[0].lower().strip('"') if first else ""
        if fw in _DECL_KEYWORDS and re.match(r"^\w+\s+\S", first):
            candidates.append(first + "\n" + body)
        else:
            candidates.append(body)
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
    r"^(model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)\s+[\"\w]")


_DOC_NAME_RE = re.compile(
    r"^(?:model|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)\s+\"?([A-Za-z0-9_\-]+)\"?")

# A `prop`/`props` header: rejected loudly, never silently dropped. The
# block is still RECOVERED (so the operator sees what the model sent) but
# it is marked for the intake to refuse with this exact error row.
_REJECTED_HEAD_RE = re.compile(r"^(prop|props)\s+[\"\w]", re.I)


def _reject_msg(word: str) -> str:
    return (f"the document opens with '{word}' - not a valid keyword. "
            + _REJECTED_KEYWORDS[word.lower()])



def _is_json_block(block: str) -> bool:
    """(2026.12.16-7) A fenced block that is a JSON object - the slotmap
    answer shape. Kept by the splitter so the intake can route it to the
    batch-mapping door; anything else that starts with a brace still has
    to parse as an object to count."""
    t = (block or "").strip()
    if not t.startswith("{") or not t.endswith("}"):
        return False
    try:
        import json as _json
        return isinstance(_json.loads(t), dict)
    except Exception:
        return False


def _is_source(block: str) -> bool:
    """designbridge's own sniffer does not know the structure track, so the
    splitter asks this instead: does any line open a document?"""
    for raw in (block or "").splitlines():
        if _DOC_START_RE.match(raw.strip()):
            return True
    return _looks_like_source(block)



def document_name(dsl: str) -> str:
    """The name the document gives itself, which is the only name that counts.

    (2026.12.19) A BARE track keyword line ("flora" on its own - a fence
    tag that rode along with the document) names nothing; the real
    declaration follows it. Returning "" on that first line cascaded into
    untitled_flora_<hash> asset names and repair replies filed as NEW
    assets instead of versions. Bare keyword lines are skipped, and the
    first real declaration is read from the first few non-comment lines -
    the declaration is at the top of a document, never 500 lines down.
    """
    seen = 0
    for raw in (dsl or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        seen += 1
        words = line.split()
        if len(words) == 1 and words[0].lower().strip('",') in TOP_KEYWORDS:
            continue                    # a bare keyword names no document
        m = _DOC_NAME_RE.match(line)
        if m:
            return m.group(1)
        if seen >= 6:
            break
    return ""



CLEAN_STATEMENTS = frozenset(BODY_KEYWORDS) | {
    # the structure grammar's statements
    "structure", "zone", "material", "place", "room", "door", "window",
    "colonnade", "stairs", "collapse", "rubble", "damage", "clear",
    # model extras
    "sfx", "light",
    # the banks' own statements ride along in BODY_KEYWORDS now
    "soundbank", "vfxbank", "vfx", "fx", "note",
    # (2026.12.16-7) showcase / group / layer / example, same contract
    "showcase", "group", "layer", "example",
}


def clean_dsl_text(text: str) -> tuple:
    """Keep ONLY the DSL, drop the prose around it.

    A pasted .txt round carries the AI's chatter - "Here are the 4 models",
    "1. tower - the keep", closing pleasantries - and when it rides the
    document the compiler reads it as broken statements. This keeps one
    document's real lines (declarations, statements, comments, blanks) and
    drops everything whose first word is not one of ours. Returns
    (clean_text, dropped_line_count); the caller SAYS how much it dropped.

    (2026.12.19) THE FLORA TRACK IS INDENTATION-BASED: a line indented
    under a part head is that part's parameters (`radius`, `taper=`,
    `on=`, `lobe ...`), so its first word is never a statement keyword.
    The whitelist used to eat every one of those lines at intake - the
    stored document was the skeleton of the tree with no params on it,
    silently (rule 19). A flora document keeps its indented lines; for
    every other track an indented line is prose and still drops. Nothing
    is silently approximated either way: florabridge refuses an indented
    line it does not understand, loudly, with the line number.

    (2026.12.19-5) BANK BODIES ARE VERBATIM. A vfx/sfx document is
    returned UNCHANGED - nothing is ever dropped. The whitelist stripped
    the v2 bank statements at intake (effect/emit/spawn/age/field/render/
    at/track and cue/osc/filter/env/lfo/mod deleted; vfxbank/showcase/
    note/light/layer/key orphaned as a skeleton), and no whitelist can
    know next year's keywords. The splitter bounds the block; the bank
    parsers (studio.vfx2) reject an unknown statement loudly with its
    line number. Boundaries here, syntax there.
    """
    kind = detect_kind_from_source(text or "")
    if kind in ("vfx", "sfx"):
        t = (text or "").rstrip() + "\n"
        return (t, 0) if t.strip() else ("", 0)
    kept, dropped = [], 0
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            kept.append(raw)
            continue
        head = line.split()[0].lower().strip('",').rstrip(":")
        if head in CLEAN_STATEMENTS or head in TOP_KEYWORDS \
                or (kind == "flora" and raw[:1] in (" ", "\t")):
            kept.append(raw)
        else:
            dropped += 1
    while kept and not kept[-1].strip():
        kept.pop()
    return "\n".join(kept), dropped


def _legacy_split_documents(text: str) -> list:
    """The 2026.12.6..19-2 splitter, kept verbatim for one job: the AUDIT.

    split_documents_audited() runs this beside the new recovery and reports
    every document the old behaviour would have silently dropped, so "the
    reply held six documents and the studio filed one" becomes a row the
    operator can read instead of a mystery. Nothing else may call this.
    """
    text = (text or "").replace("\r\n", "\n")
    if not text.strip():
        return []
    docs = []
    for m in re.finditer(r"```[ \t]*([^\n]*)\r?\n(.*?)(?:\r?\n[ \t]*)?```", text, re.S):
        first, body = (m.group(1) or "").strip(), m.group(2) or ""
        fw = first.split()[0].lower().strip('"') if first else ""
        if fw in _DECL_KEYWORDS and re.match(r"^\w+\s+\S", first):
            block = (first + "\n" + body).strip("\n").rstrip()
        else:
            block = body.strip("\n").rstrip()
        inner = SENTINEL_RE.search(block)
        if inner:
            block = inner.group(1).strip("\n").rstrip()
        if _is_source(block) or _is_json_block(block):
            docs.append(block)
    if docs:
        return docs
    for m in re.finditer(r"(?:^|\n)[ \t]*(\{[^{}]*\"format\"[^{}]*strata\.slotmap[^{}]*\}(?:.|\n)*?\n\})", text):
        docs.append(m.group(1).strip())
    sent = re.findall(r"<<<\s*DESIGN.*?>>>(.*?)<<<\s*/?\s*DESIGN\s*>>>", text, re.S)
    for block in sent:
        if _is_source(block):
            docs.append(block.strip("\n").rstrip())
    if docs:
        return docs
    current = []
    for rawline in text.split("\n"):
        if _DOC_START_RE.match(rawline.strip()) and current and any(l.strip() for l in current):
            docs.append("\n".join(current).strip("\n").rstrip())
            current = [rawline]
        else:
            current.append(rawline)
    if current and any(l.strip() for l in current):
        docs.append("\n".join(current).strip("\n").rstrip())
    return [d for d in docs if _is_source(d)]


# (2026.12.19-4) SPAN-BASED SPLITTING. The old splitter had two ways to
# silently lose whole documents, and both fired on the same real reply
# (four <<<DESIGN>>>-wrapped weapons + a vfxbank fence + a soundbank
# fence whose closer never came):
#
#   1. EARLY RETURN ON FENCES - "if docs: return docs" after the fence
#      pass. A reply that mixed fenced banks with sentinel-wrapped
#      models filed ONLY the fenced banks: four weapons and a sound bank
#      evaporated between the clipboard and the library, no error anywhere.
#   2. THE FENCE PASS REQUIRED A CLOSING ``` - a model that drops the
#      closer (the last block of a long reply) deleted its own block.
#      FENCE_RE has tolerated EOF since 2026.12.6; the splitter did not.
#
# The fix is structural, not another regex: recover EVERY kind of block
# with its span, merge by position, keep the ones that are documents -
# fences (closed or not), sentinels per block, BEGIN/END markers, slotmap
# JSON, and whatever bare declarations remain in the uncovered text.


def _fence_spans(raw: str) -> list:
    """Every fence as (start, end, first_line, body, closed).

    Pairing is sequential over ALL ``` marker lines, so a closer is never
    confused with the next opener; an ODD final marker (the model dropped
    the closer) runs to EOF and is marked closed=False.
    """
    marks = [m for m in re.finditer(r"```[ \t]*([^\n]*)\r?(?:\n|$)", raw)]
    out = []
    for i in range(0, len(marks), 2):
        m = marks[i]
        start_content = m.end()
        if i + 1 < len(marks):
            close = marks[i + 1]
            end, closed = close.start(), True
        else:
            end, closed = len(raw), False
        body = raw[start_content:end]
        if closed:
            body = re.sub(r"\r?\n?[ \t]*\Z", "", body)
        out.append((m.start(), end, (m.group(1) or "").strip(), body, closed))
    return out


# (2026.12.19-5) TYPED MULTI-BLOCK SPLITTING ---------------------------------
#
# The operator's audit of a reply holding 4 models + 1 vfxbank + 1
# soundbank found the intake doing exactly two things wrong:
#
#   MISSED MODELS - the legacy splitter returned after the fence pass,
#                   so the four <<<DESIGN>>>-wrapped models evaporated and
#                   the two fenced banks came back as the only documents;
#                   a fence holding TWO documents still filed ONE, and a
#                   bare (unfenced) bank was carved by a whitelist that
#                   did not know one single v2 word.
#   STRIPPED LINES - the intake cleaner ran a line whitelist over every
#                   document, and the whitelist had never heard of the v2
#                   banks: vfxbank/showcase/note/light/layer/key survived
#                   (they were already on the list), while effect/emit/
#                   spawn/age/field/render/at/track and cue/osc/filter/
#                   env/lfo/mod were silently deleted - the bank reached
#                   the compiler as its skeleton with orphaned light/layer/
#                   key children and blank gaps where the v2 lines were.
#
# Three rules fix the CLASS, not the instance:
#   1. EVERY recovered span (fence, sentinel, marker) AND the remaining
#      bare text are cut on top-level declarations, so N documents in
#      one fence become N documents - each carrying its own TYPE and ID
#      to the caller. Nothing downstream ever labels a bank a model.
#   2. bank bodies ride VERBATIM (clean_dsl_text never touches them);
#   3. a block continues across indented children, blank lines and
#      comments, and ends at the next top-level declaration or at
#      column-0 prose (two lines of it; one rides as grace).

# The v2 bank vocabulary: every statement head studio.vfx2's grammar
# accepts at column 0 or as a wrapped continuation line - effect/cue
# children and their wrapped forms, the cue's own param heads, the
# track/key lines. Only ever consulted INSIDE a bank block; for a model
# these words are prose ("at the top of the arm..."), never statements.
_BANK_BODY_KEYWORDS = frozenset({
    # v2 heads that open blocks
    "effect", "cue", "track", "key",
    # effect children (indented or wrapped)
    "emit", "spawn", "age", "field", "render", "light", "at", "on",
    "burst", "hitstop",
    # wrapped continuation heads (vfx2's _AGE/_FIELD/_SPAWN/_LIGHT/_RENDER
    # continuation sets honour these on their own lines)
    "size", "alpha", "color", "spin", "drag", "gravityscale", "emissive",
    "width", "gravity", "wind", "turbulence", "vortex", "attract",
    "collide", "buoyancy", "speed", "dir", "life", "mass", "rot0",
    "alpha0", "seedjitter", "intensity", "radius", "flicker", "shadows",
    "blend", "soft", "fresnel", "hdr", "uvscroll", "flipbook", "tess",
    "widthoverlength", "orient", "sheet", "mesh", "kind",
    # cue children and the cue's wrapped param heads
    "layer", "osc", "filter", "env", "lfo", "mod", "sample",
    "bus", "duck", "duckother", "reverb", "distance", "occlude",
    "doppler", "priority", "maxvoices", "variance", "gain", "pitch",
    "seed", "loop", "dur",
})

# The declarations that ALWAYS start a new block, at any indent, inside
# any span or in bare text. sfx/vfx/fx are deliberately NOT here: they are
# legal top-level statements INSIDE a model (custom fx/sfx definitions)
# and only open a bank when nothing is open - the old bare path split a
# model at its own `sfx` line and filed the fragment as a second document.
_SPLIT_DECL_RE = re.compile(
    r"^(model|texture|design|structure|flora|soundbank|vfxbank)"
    r"\s+[\"\w]")

# Every declaration a block may open with, including the rejected ones -
# the cutter must still CUT on them so a `prop x` reply yields blocks the
# intake can refuse BY NAME instead of a blob.
_CUT_ANY_DECL_RE = re.compile(
    r"^(model|prop|props|texture|design|structure|flora|soundbank|vfxbank)"
    r"\s+[\"\w]", re.I)


def _cut_vocab(kind: str) -> frozenset:
    """The statement vocabulary that continues a block of this kind."""
    base = frozenset(BODY_KEYWORDS)
    if (kind or "") in ("vfx", "sfx"):
        return base | _BANK_BODY_KEYWORDS
    return base


def _stmt_head(raw: str, vocab) -> str:
    """The statement head of a line: first word, quotes/colons stripped,
    any =value tail dropped ("bus=combat" opens with the head "bus")."""
    s = (raw or "").strip()
    if not s:
        return ""
    return s.split()[0].lower().strip('",').rstrip(":").split("=")[0]


def _cut_typed(lines, base=1, how="bare"):
    """One line stream -> TYPED BLOCKS. The 19-5 core.

    A block opens on a top-level track declaration - or, when nothing is
    open, on a bare bank head (sfx/vfx/fx) - continues across indented
    children, blank lines and comments, and closes at the NEXT
    declaration or after two consecutive column-0 lines that are not
    statements of the open kind. Trailing prose that rode inside is
    popped on close, so the block handed up is tight at the end.
    """
    blocks = []
    cur = None

    def _close():
        nonlocal cur
        if cur is None:
            return
        buf = cur["lines"]
        vocab = _cut_vocab(cur["kind"])
        while buf and buf[-1].strip() and _stmt_head(buf[-1], vocab) not in vocab \
                and not buf[-1].strip().startswith(("#", "//")):
            buf.pop()
        while buf and not buf[-1].strip():
            buf.pop()
        body = "\n".join(buf).strip("\n").rstrip()
        if body:
            blocks.append({"type": cur["kind"], "id": cur["id"],
                           "body": body, "start": cur["start"], "how": how,
                           "reject": cur.get("reject", ""),
                           "head": body.split("\n", 1)[0].split()[0]
                           if body.split("\n", 1)[0].split() else ""})
        cur = None

    for n, raw in enumerate(lines, 1):
        line = raw.strip()
        if not line:
            if cur is not None:
                cur["lines"].append(raw)
            continue
        if line.startswith(("```", "#", "//")):
            if cur is not None:
                cur["lines"].append(raw)
            continue
        first = line.split()[0].lower().strip('",').rstrip(":")
        if _CUT_ANY_DECL_RE.match(line) or (cur is None and _DOC_START_RE.match(line)):
            _close()
            kind = _DECL_TO_KIND.get(first, first)
            if first in _REJECTED_KEYWORDS:
                # LOUD, NAMED, REFUSED: the block is recovered for the
                # receipt but marked rejected, so the intake files NOTHING
                # and says exactly why. The name is still read off the line
                # so the error can name the asset the model meant.
                mid = re.match(r"^\w+\s+\"?([A-Za-z0-9_\-]+)\"?", line)
                cur = {"kind": kind, "id": (mid.group(1) if mid else first),
                       "lines": [raw], "start": base + n - 1, "misses": 0,
                       "reject": _REJECTED_KEYWORDS[first]}
                continue
            mid = _DOC_NAME_RE.match(line)
            cur = {"kind": kind, "id": (mid.group(1) if mid else first),
                   "lines": [raw], "start": base + n - 1, "misses": 0}
            continue
        if cur is None:
            continue                      # prose between blocks
        vocab = _cut_vocab(cur["kind"])
        if raw[:1] in (" ", "\t"):
            cur["lines"].append(raw)      # a child, never prose
            cur["misses"] = 0
            continue
        if _stmt_head(raw, vocab) in vocab:
            cur["lines"].append(raw)
            cur["misses"] = 0
            continue
        # column-0 prose: one line of grace, two ends the block
        cur["lines"].append(raw)
        cur["misses"] += 1
        if cur["misses"] >= 2:
            _close()
    _close()
    return blocks


def split_typed_blocks(text: str) -> tuple:
    """Every document the reply holds, TYPED - (blocks, system_diags).

    blocks: [{"type": "model" | "vfxbank" | "soundbank" | "texture" |
              "structure" | "flora" | "prop" | "sfx" | "vfx" | "slotmap",
              "id": "<the name the document gives itself>",
              "body": "<the verbatim DSL>",
              "start": <1-based line in the reply>,
              "how": "fence" | "sentinel" | "marker" | "bare"}]
    in paste order. The type is the block's OWN declaration, never a
    guess - a vfxbank is a vfxbank on the way in, so nothing downstream
    can label a bank a model, and a multi-document fence yields one typed
    entry per document it holds.

    diags: the studio-channel rows (SPLIT-DROP, FENCE-OPEN), shaped like
    parser errors so every consumer that prints compiler diagnostics
    prints these beside them, in a section of their own: these are the
    STUDIO's errors, never the document's.
    """
    raw = (text or "").replace("\r\n", "\n")
    if not raw.strip():
        return [], []
    diags = []

    # ---- the malformed/legacy delimiters, FLAGGED, never silent --------
    # (2026.12.20-7) The operator's law: raw `<<<DESIGN ...>>>` wrappers are
    # MALFORMED today. The content is still recovered (nothing is lost), but
    # every occurrence gets an explicit error row naming the line - the old
    # build swallowed the delimiters and the operator could not tell a
    # recovered document from a dropped one.
    for m in SENTINEL_RE.finditer(raw):
        ln = raw[:m.start()].count("\n") + 1
        diags.append(["system", ln,
                      "<<<DESIGN ... >>> delimiters are malformed - the "
                      "document inside was recovered, but the studio no "
                      "longer accepts this wrapper",
                      "send each document in one fenced block: ``` on its own "
                      "line, the document, then ``` on its own line",
                      "SENTINEL-DEPRECATED"])

    # ---- collect every candidate with its span, in text order ----------
    cands = []          # (start, end, block, how)
    for s, e, first, body, closed in _fence_spans(raw):
        fw = first.split()[0].lower().strip('"') if first else ""
        if fw in _DECL_KEYWORDS and re.match(r"^\w+\s+\S", first):
            block = (first + "\n" + body).strip("\n").rstrip()
        else:
            block = body.strip("\n").rstrip()
        inner = SENTINEL_RE.search(block)
        if inner:
            block = inner.group(1).strip("\n").rstrip()
        if not closed and block.strip():
            ln = raw[:s].count("\n") + 1
            diags.append(["system", ln,
                          "fence opened here was never closed - recovered to the end of the reply",
                          "close the block with a bare ``` line on its own",
                          "FENCE-OPEN"])
        cands.append((s, e, block, "fence"))
    for m in SENTINEL_RE.finditer(raw):
        cands.append((m.start(), m.end(), (m.group(1) or "").strip("\n").rstrip(), "sentinel"))
    for m in MARKER_RE.finditer(raw):
        cands.append((m.start(), m.end(), (m.group(1) or "").strip("\n").rstrip(), "marker"))
    for m in re.finditer(r"(?:^|\n)[ \t]*(\{[^{}]*\"format\"[^{}]*strata\.slotmap[^{}]*\}(?:.|\n)*?\n\})", raw):
        cands.append((m.start(), m.end(), (m.group(1) or "").strip(), "slotmap"))

    # ---- accept by position, skipping blocks fully contained in an
    # accepted one. Containment is DEDUPLICATION (a fence inside a
    # sentinel is the same document recovered twice), never a drop: a
    # block that only partially overlaps is still accepted, because it
    # carries lines the earlier span does not.
    cands.sort(key=lambda c: (c[0], -(c[1])))
    accepted = []       # (start, end, block, how)
    for s, e, block, kind in cands:
        if not block:
            continue
        if any(s >= a and e <= b for a, b, _b, _h in accepted):
            continue
        if _is_source(block) or _is_json_block(block):
            accepted.append((s, e, block, kind))

    # ---- cut every accepted span into TYPED blocks. A span that is a
    # JSON slotmap stays one block; a span that holds N documents
    # becomes N blocks - the multi-block fence the old splitter filed
    # as one.
    typed = []
    for s, e, block, how in accepted:
        if _is_json_block(block):
            typed.append({"type": "slotmap", "id": "", "body": block,
                          "start": raw[:s].count("\n") + 1, "how": how,
                          "reject": ""})
            continue
        typed.extend(_cut_typed(block.splitlines(),
                                base=raw[:s].count("\n") + 1, how=how))

    # ---- `prop`/`props` heads inside fence-tag lines: the cutter sees the
    # declaration inside the block, but a fence line like ```prop weapon_x
    # carries the header in the TAG - flag it here so nothing rides silent.
    for s, e, first, body, closed in _fence_spans(raw):
        fw = first.split()[0].lower().strip('"') if first else ""
        if fw in _REJECTED_KEYWORDS:
            ln = raw[:s].count("\n") + 1
            diags.append(["system", ln, _reject_msg(fw),
                          _REJECTED_KEYWORDS[fw], "BAD-KEYWORD"])

    # ---- bare declarations in whatever the spans did not cover ----------
    masked = list(raw)
    for a, b, _b, _h in accepted:
        for i in range(a, min(b, len(masked))):
            if masked[i] != "\n":
                masked[i] = " "
    masked_text = "".join(masked)
    for blk in _cut_typed(masked_text.split("\n"), base=1, how="bare"):
        if blk["body"] and not any(blk["body"] == t["body"] for t in typed):
            typed.append(blk)

    # ---- exact start lines (a stripped fence shifts the body), then
    # paste order; identical bodies dedupe exactly as they always have.
    for b in typed:
        if b["type"] == "slotmap":
            continue
        head = b["body"].split("\n", 1)[0][:80]
        p = raw.find(head)
        if p >= 0:
            b["start"] = raw[:p].count("\n") + 1
    typed.sort(key=lambda b: b["start"])
    seen, uniq = set(), []
    for b in typed:
        if b["body"] in seen:
            continue
        seen.add(b["body"])
        uniq.append(b)
    typed = uniq

    # ---- every rejected block says so, by name, with its line ----------
    for b in typed:
        if b.get("reject"):
            diags.append(["system", b.get("start") or 0,
                          f"document '{b.get('id') or '(unnamed)'}': "
                          + _reject_msg(str(b["body"].split("\n", 1)[0].split()[0]).lower()),
                          b["reject"], "BAD-KEYWORD"])

    # ---- the audit: what the old build would have silently filed ---------
    legacy = _legacy_split_documents(raw)
    legacy_keys = {document_name(d) for d in legacy if document_name(d)}
    legacy_keys |= {d for d in legacy}
    dropped = []
    for b in typed:
        nm = b["id"] or document_name(b["body"])
        if nm and nm not in legacy_keys and b["body"] not in legacy_keys:
            dropped.append(nm)
    if dropped:
        diags.insert(0, ["system", 0,
                         "the splitter dropped document(s) the reply held: "
                         + ", ".join(dict.fromkeys(dropped)),
                         "recovered by the span-based splitter this round - "
                         "this row is the honesty trail, no action needed",
                         "SPLIT-DROP"])
    return typed, diags


def split_documents_audited(text: str) -> tuple:
    """Cut one pasted blob into the documents it holds - ALL of them.

    (2026.12.19-5) A thin wrapper over split_typed_blocks(): the bodies
    returned here are what this function has always returned, and the
    studio-side diags (SPLIT-DROP, FENCE-OPEN) are the same rows. Call
    split_typed_blocks() directly when you also want each document's own
    TYPE and declared ID - the receipt should never guess a bank is a
    model again.
    """
    blocks, diags = split_typed_blocks(text)
    return [b["body"] for b in blocks], diags


def split_documents(text: str) -> list:
    """Cut one pasted blob into the separate documents it holds.

    A session with a text AI produces several documents at once - six props
    in one answer, or three takes on the same mob - and pasting them back
    one at a time is the slowest part of the loop. Fenced blocks, sentinel
    blocks, BEGIN/END markers, slotmap JSON and bare declarations are ALL
    recovered in the same pass (2026.12.19-4): an early return on the
    first kind that matched used to file one fenced bank out of a
    six-document reply.

    Call split_documents_audited() when you also want the studio-side
    diagnostics (documents the old behaviour would have dropped, unclosed
    fences recovered to EOF). Call split_typed_blocks() when you also want
    each document's own type and declared id - model / vfxbank /
    soundbank / ... - instead of re-deriving them downstream.
    """
    docs, _diags = split_documents_audited(text)
    return docs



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
# the identity it looks like it should be. (2026.12.16-5) `fx` declares a
# vfx bank exactly like `vfxbank` does - the two spellings are one track.
_KIND_DECL_RE = re.compile(r"^(model|prop|texture|design|structure|flora|soundbank|sfx|vfxbank|vfx|fx)\b")


_DECL_TO_KIND = {"model": "model", "prop": "prop", "texture": "texture",
                 "design": "prop", "structure": "structure", "flora": "flora",
                 "soundbank": "sfx", "sfx": "sfx",
                 "vfxbank": "vfx", "vfx": "vfx", "fx": "vfx"}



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
    # (2026.12.16-5) SFX finally has hints of its own. It never did, so the
    # brief "a whoosh sound effect" scored vfx ("effect" is a vfx hint and
    # nothing outweighed it) and "a sound bank of factory cues" scored
    # nothing at all. Sound vocabulary is its own track now.
    "sfx": ("sfx", "sound", "audio", "sound effect", "sound bank", "sound design",
            "whoosh", "boom", "thump", "chime", "cue", "cues", "hiss", "beep",
            "hum", "clang", "alarm", "footstep", "ambience", "jingle"),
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
    ("vfx", re.compile(r"^(?:vfx|fx|effect)\b")),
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
    """Guess a track from a brief, for an AUTO asset with no source yet.

    (2026.12.16-5) "sound effect" is resolved BEFORE scoring: the phrase
    contains the vfx hint word "effect", so every sound brief that used
    the word scored vfx. The phrase becomes an unambiguous sfx token
    first, then the ordinary vocabulary decides.
    """
    t = (text or "").lower().replace("sound effects", "sfx_token") \
                      .replace("sound effect", "sfx_token")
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
