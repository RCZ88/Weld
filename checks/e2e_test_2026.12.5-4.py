#!/usr/bin/env python3
"""E2E for build 2026.12.5-4 — the frozen stylesheet contract.

Run:  python3 checks/e2e_test_2026.12.5-4.py [port]

The 2026.12.5-4 fix was about one file: ui/css/studio.tailwind.css.
The server swaps the CDN compiler for that frozen sheet on every
load, so the sheet must cover every utility class the UI uses. This
suite locks that contract in place:

  1. health reports the current build
  2. the served page uses the offline sheet (no CDN tailwind tag)
  3. the sheet covers every class in ui/ (the tool's --check, run as
     a subprocess, must exit 0)
  4. the DEAD declarations that broke the header cannot come back:
     no `min-w:` / `max-w:` / `min-h:` properties anywhere
  5. the header's critical utilities are actually IN the sheet with
     correct declarations (min-w-[130px], max-w-[480px], max-w-[340px]
     replacements, the min-[1300px]: ladder, !important variants)
  6. the CSS is syntactically loadable (every line rule parses; no
     unbalanced braces)
"""
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "ui" / "css" / "studio.tailwind.css"
PORT = sys.argv[1] if len(sys.argv) > 1 else "8765"
BASE = f"http://127.0.0.1:{PORT}"
PASS = FAIL = 0


def check(name, ok, why=""):
    global PASS, FAIL
    print(("  PASS  " if ok else "  FAIL  ") + name + (f" — {why}" if why and not ok else ""))
    PASS, FAIL = PASS + (1 if ok else 0), FAIL + (0 if ok else 1)


def _build_key(b):
    """Parse 'YYYY.MM.DD-N' into a sortable tuple - a lexical compare says
    '2026.12.15-2' < '2026.12.5-4' because '1' < '5', which is wrong the
    moment a build lands on the 15th of a month."""
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{1,2})-(\d+)$", (b or "").strip())
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0, 0)


def main():
    print("== health ==")
    with urllib.request.urlopen(BASE + "/api/health", timeout=15) as r:
        h = __import__("json").loads(r.read().decode())
    check("health reports the current build (>= 2026.12.5-4)",
          _build_key(h.get("build", "")) >= (2026, 12, 5, 4), str(h.get("build")))

    print("== the served page uses the offline sheet ==")
    with urllib.request.urlopen(BASE + "/", timeout=15) as r:
        html = r.read().decode()
    check("no CDN tailwind script tag in the served HTML",
          "cdn.tailwindcss.com" not in html)
    check("the offline sheet link is present",
          "ui/css/studio.tailwind.css" in html)
    # (2026.12.18-1) The pin can no longer rot: it reads the stamp the
    # page ACTUALLY carries and demands it equal /api/health's build
    # (the 12.17-3 hand-typed-chip bug) and sit at or above this round's
    # floor. An exact-literal pin went stale twice (12.16-1 while the
    # build ran 12.17-4); equality with health keeps the meaning — "the
    # tag the UI stamps is the build we are running" — on every bump.
    m_tag = re.search(r"window\.DB_BUILD = '([^']+)'", html)
    tag = m_tag.group(1) if m_tag else ""
    check("the served page carries the current build tag",
          bool(tag) and tag == h.get("build", "")
          and _build_key(tag) >= (2026, 12, 18, 1),
          f"page {tag!r} vs health {h.get('build')!r}")

    print("== the sheet covers every class in ui/ ==")
    proc = subprocess.run(
        [sys.executable, str(ROOT / "tools" / "patch_tailwind_fallback.py"), "--check"],
        capture_output=True, text=True, cwd=str(ROOT))
    check("patch_tailwind_fallback --check exits 0", proc.returncode == 0,
          (proc.stdout + proc.stderr).strip()[-200:])

    print("== the dead-declaration class of bug cannot come back ==")
    css = SHEET.read_text(encoding="utf-8")
    bad = re.findall(r"\{[^}]*(?:^|;)\s*(min-w|max-w|min-h):[^;}]*", css)
    check("no `min-w:` / `max-w:` / `min-h:` pseudo-properties", not bad, str(bad[:3]))

    print("== the header's critical utilities, with correct declarations ==")
    # (selector, expected declaration) — selectors written as they appear
    # in the sheet, backslash escapes and all; re.escape does the matching.
    # (2026.12.6-3) A utility may be covered by EITHER the generated sheet
    # or studio.css's own plain-CSS block (the tool accepts both as
    # coverage, and several ladder rungs live there by design) — so the
    # check accepts the rule in either file.
    studio_css = (ROOT / "ui" / "css" / "studio.css").read_text(encoding="utf-8")
    for cls, want in [
        (r".min-w-\[130px\]", "min-width:130px"),
        (r".max-w-\[1100px\]", "max-width:1100px"),
        (r".max-w-\[240px\]", "max-width:240px"),
        (r".min-\[1500px\]\:inline", "display:inline"),
        (r".min-\[1600px\]\:inline", "display:inline"),
        # (2026.12.18-1) the 1800px rung's class is flex now, not
        # inline-flex - the regeneration dropped the dead rule and this
        # expectation went stale with it (index.html:1831).
        (r".min-\[1800px\]\:flex", "display:flex"),
        (r".\!p-2", "padding:0.5rem!important"),
        (r".justify-start", "justify-content:flex-start"),
    ]:
        # Whitespace-tolerant declaration match: studio.css writes
        # `max-width: 240px` (spaced), the generated sheet writes
        # `max-width:240px` (compact). Both are the same rule.
        want_pat = re.escape(want).replace(re.escape(":"), r":\s*").replace(re.escape(","), r",\s*")
        pat = re.escape(cls) + r"\s*\{[^}]*" + want_pat
        check(f"{cls} → {want}",
              re.search(pat, css) is not None or re.search(pat, studio_css) is not None)

    print("== the sheet parses (balanced braces, sane rule shapes) ==")
    depth = 0
    line_ok = True
    for line in css.splitlines():
        line = line.strip()
        if not line or line.startswith("/*") or line.startswith("*") or line.startswith("@"):
            depth += line.count("{") - line.count("}")
            continue
        depth += line.count("{") - line.count("}")
        if "{" in line and not re.match(r"^[.#@\[]|from|to|[0-9]", line[:1] or "#"):
            line_ok = False
    check("braces balanced through the whole sheet", depth == 0, f"depth={depth}")
    check("every rule line starts sane", line_ok)

    print(f"\n{PASS} passed, {FAIL} failed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
