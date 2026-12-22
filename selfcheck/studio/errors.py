"""ERROR CLASSES - the studio's own failures vs the document's failures.

(2026.12.19-4) THE SPLIT THE OPERATOR ASKED FOR, verbatim:

  "WHY HAVE YOU NOT SPLIT THE ERRORS PROPERLY? THE ERRORS OF THE SYSTEM
   AND THE ERRORS OF THE MODEL SYNTAX STUFF SHOULD BE SEPARATED."

Before this module there was ONE error channel: whatever the parser said
was "the error", and everything the studio itself broke - the splitter
dropping whole documents, the cleaner eating legal statements, a
compiler crash - either never surfaced at all or arrived dressed as a
document error ("[ERROR] input: ..."). Two different things were
indistinguishable, and the more dangerous one was invisible.

The contract now:

  SYSTEM errors   - the STUDIO mishandled a legal reply. The splitter
                    dropped documents the reply held; the cleaner deleted
                    statements the manual teaches; the compiler crashed.
                    These are OUR bugs. They are reported even when the
                    documents themselves compile clean, because "the
                    compile passed" is a lie when four of six assets
                    never arrived.
  SYNTAX errors   - the DOCUMENT violates its grammar. Unknown kinds,
                    bad colours, duplicate names, stray tokens. These
                    belong to the authoring AI; the fix is in the source,
                    not in the studio.

Every consumer that prints diagnostics prints them in two sections with
different headers, and the counts ride separately (commit rows carry
errors= for syntax and system_errors= for the studio channel). A
compile that PASSES with system errors present is reported as
"PASS (with studio handling notes)" at the intake; a compile that
CRASHES is a system FAIL, never a document FAIL.
"""

from __future__ import annotations

SYSTEM = "system"
SYNTAX = "syntax"

_ROW_SHAPE = ["error", 0, "", "", ""]


def row(channel: str, line, msg: str, fix: str, code: str) -> list:
    """One diagnostic row in the studio's universal shape:
    [channel, line, message, fix, code]. channel is 'system' or 'syntax'."""
    return [channel, line or 0, str(msg), str(fix), str(code)]


def ensure_channel(doc) -> None:
    """Give any parsed doc its system channel if it does not have one.

    Parsers know their own grammar (that is the syntax channel); the
    studio's handling around them is attached from outside, so every doc
    carries an empty system_errors/system_warnings list until something
    on the studio side actually goes wrong.
    """
    if not hasattr(doc, "system_errors"):
        doc.system_errors = []
    if not hasattr(doc, "system_warnings"):
        doc.system_warnings = []
    return None


def _as_row(d, channel):
    """Any diagnostic shape as one channel row. Three shapes exist in the
    wild: the plain [sev, line, msg, fix, code] list (banks, models), the
    prop track's Diag OBJECT (attributes, not iterable), and a row that
    already carries a channel prefix. All become [channel, line, msg,
    fix, code] - never a crash on a doc the studio has compiled for
    months."""
    if isinstance(d, (list, tuple)):
        parts = list(d)
    else:
        parts = [getattr(d, "sev", getattr(d, "level", "")),
                 getattr(d, "line", 0),
                 getattr(d, "msg", getattr(d, "message", "")),
                 getattr(d, "fix", getattr(d, "hint", "")),
                 getattr(d, "code", "")]
    if len(parts) < 5:
        parts += [""] * (5 - len(parts))
    return [channel, parts[1], parts[2], parts[3], parts[4]]


def _channel_of(d):
    """'system' when the row already says so, else the default channel."""
    head = ""
    if isinstance(d, (list, tuple)) and d:
        head = str(d[0])
    else:
        head = str(getattr(d, "sev", getattr(d, "level", "")) or "")
    h = head.lower()
    if h.startswith("sys"):
        return SYSTEM
    if h.startswith("syn"):
        return SYNTAX
    return ""


def split_doc_diags(doc):
    """(system_rows, syntax_rows, system_warns, author_warns) off a doc.

    Parser diagnostics keep their historic shapes - lists on most tracks,
    Diag OBJECTS on the prop track - and all of them become channel rows
    here. A row that already carries a channel prefix ('system'/'syntax')
    routes by it, so the splitter's diagnostics and a v2 parser's own
    split flow through unchanged.
    """
    ensure_channel(doc)
    system_rows = [list(r) for r in (getattr(doc, "system_errors", None) or [])]
    syntax_rows = []
    for d in (getattr(doc, "errors", None) or []):
        ch = _channel_of(d)
        if ch == SYSTEM:
            system_rows.append(_as_row(d, SYSTEM))
        else:
            syntax_rows.append(_as_row(d, SYNTAX))
    system_warns = [list(r) for r in (getattr(doc, "system_warnings", None) or [])]
    author_warns = []
    for d in (getattr(doc, "warnings", None) or []) +             (list(getattr(doc, "diags", None) or []) if not hasattr(doc, "warnings") else []):
        if str((d[0] if isinstance(d, (list, tuple)) else
                getattr(d, "sev", "")) or "").lower().startswith("err"):
            syntax_rows.append(_as_row(d, SYNTAX))    # a misplaced error row
            continue
        if _channel_of(d) == SYSTEM:
            system_warns.append(_as_row(d, "system-note"))
        else:
            author_warns.append(_as_row(d, "warn"))
    return system_rows, syntax_rows, system_warns, author_warns


def crash_row(where: str, exc: Exception) -> list:
    """A compiler crash as a system row - never a document error again."""
    return row(SYSTEM, 0,
               f"the compiler crashed in {where}: {type(exc).__name__}: {exc}",
               "this is a studio bug, not a document error - report it with "
               "the source that triggered it",
               "STUDIO-CRASH")


def sections_text(doc, prefix: str = "") -> str:
    """The two report sections, ready to append to any compile report.

    Empty when nothing went wrong on either side, so clean documents read
    clean. The headers name the class explicitly so the reader never has
    to guess whose fault the row is.
    """
    system_rows, syntax_rows, system_warns, author_warns = split_doc_diags(doc)
    out = []
    if system_rows:
        out.append(prefix + "SYSTEM ERRORS - the studio's own handling (our bug, "
                   "not the document's)")
        for r in system_rows:
            out.append(prefix + f"  [SYSTEM] line {r[1]}: {r[2]}")
            if r[3]:
                out.append(prefix + f"           fix: {r[3]}")
    if syntax_rows:
        out.append(prefix + "SYNTAX ERRORS - the document's grammar (fix the source)")
        for r in syntax_rows:
            out.append(prefix + f"  [SYNTAX] line {r[1]}: {r[2]}")
            if len(r) > 3 and r[3]:
                out.append(prefix + f"          fix: {r[3]}")
    if system_warns:
        out.append(prefix + "SYSTEM NOTES")
        for r in system_warns:
            out.append(prefix + f"  [SYSTEM-NOTE] line {r[1]}: {r[2]}")
    if author_warns:
        out.append(prefix + "AUTHOR NOTES")
        for r in author_warns:
            out.append(prefix + f"  [NOTE] line {r[1]}: {r[2]}")
    return ("\n".join(out) + "\n") if out else ""


def counts(doc) -> dict:
    """The two counts, for commit rows and UI badges."""
    system_rows, syntax_rows, system_warns, author_warns = split_doc_diags(doc)
    return {"systemErrors": len(system_rows), "syntaxErrors": len(syntax_rows),
            "systemWarnings": len(system_warns), "authorWarnings": len(author_warns)}
