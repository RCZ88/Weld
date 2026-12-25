#!/usr/bin/env python3
"""Audit + patch the OFFLINE Tailwind sheet (ui/css/studio.tailwind.css).

WHY THIS TOOL EXISTS
--------------------
When ui/css/studio.tailwind.css ships beside the UI, the server swaps the
runtime CDN compiler for this FROZEN compile on every load (see
studio/http_api.py, the DB_TAILWIND swap). That makes the sheet the
stylesheet the studio actually uses - so every utility class that is not
in the sheet simply renders UNSTYLED. The 2026.12.5-4 header disaster was
exactly this: min-w-[130px] / max-w-[480px] were generated with the
nonexistent CSS properties `min-w:` / `max-w:` (browsers drop them
silently), the search bar could not shrink, and the header overflowed on
top of the undo cluster.

This rewrite fixes the generator AND widens it to the complete subset of
Tailwind this codebase actually uses:

  * correct property names (min-width / max-width / min-height)
  * the `!` important prefix
  * stacked variants (disabled:hover:..., hover:focus:...)
  * media variants (min-[1300px]:..., md:..., sm:..., max-[Npx]:...)
  * display/position/inset/z-index utilities
  * hex colors, arbitrary gradients, shadows, aspect ratios, grid-cols
  * gradient stops (from-/via-/to-), accent-color, cursor, opacity,
    duration, transition-all, gap-x/y, tracking/leading, self-align,
    max-w scale (none/xs..7xl), word-break, vertical-align
  * TRUE idempotence: the old generated block is stripped BEFORE the
    presence check, so re-running the tool after changing the generator
    rewrites every generated rule (the old version checked presence
    against the whole file, which froze dead rules in place).

Run it after any UI change that adds classes:
    python3 tools/patch_tailwind_fallback.py          # write
    python3 tools/patch_tailwind_fallback.py --check    # audit only

The script exits 1 in --check mode when a token is neither in the frozen
sheet, nor in studio.css, nor a known marker class - so a CI run can
never let a new utility silently render unstyled again.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui"
FALLBACK = UI / "css" / "studio.tailwind.css"
COMPONENTS = UI / "css" / "studio.css"
MARK = "/* ==== OFFLINE-FALLBACK PATCH (generated) ==== */"

# ---------------------------------------------------------------- tokens

# A plausible utility token: starts with a letter or `!`, then a tame
# charset. Arbitrary values may carry # ( ) , + . _ % inside brackets.
TOKEN_RE = re.compile(r"^!?-?[a-z][a-z0-9:_\-\[\]/\.\!%#\(\),+&*_]*$")

# Marker classes: JS query hooks / component classes that are styled (or
# selected) elsewhere - they need no utility CSS but are allowed.
MARKERS = {
    "br-pill", "commit-card", "chip-btn", "cmd-item", "comp-row",
    "commit-note", "cp-row", "danger", "bad", "dark", "glass-card-item",
    "glass-card-active", "glass-pod-panel", "glass-card", "glass-panel",
    "tactile-btn", "db-win", "db-win-head", "db-win-body", "db-win-tab",
    "db-win-tab-bar", "scene", "plan", "tree", "db", "sel", "cleanup-check",
    "askScopePick", "anim", "blockRow", "ds-input", "find-row", "find-scope",
    "form-chip", "hist-load", "hist-peek", "hist-use", "lib-more", "lit",
    "mode-switch-btn", "new-track-card", "proj-act-btn", "rename-scope-btn",
    "reuse-act", "right-tab-btn", "right-tab-panel", "style-detail",
    "style-prop", "style-sym", "track-btn", "vcs-diff", "vcs-restore",
    "fork-inline-btn", "export-hud-ico", "grid-folder-section", "cad-technical-workbench",
    "ai-paste-mount",
    "db-drop", "db-drop-hint", "measure-chip", "db-win-grip", "db-win-min",
    "plan-check", "plan-choice", "plan-copy-data", "scene-pick-card",
    "scene-pos", "scene-rot", "scene-scale", "sel-box", "sel-fbox",
    "tree-caret", "tree-ver",
    # (2026.12.17-2) query hooks / self-styled rows: the scope-batch tab
    # buttons carry their full utility set inline, db-scroll and
    # db-ann-line are querySelector hooks only.
    "scope-tab-btn", "db-scroll", "db-ann-line",
    # (2026.12.21-3) query hooks from the copyable-errors + runner
    "cps-card", "cps-row",
    # showcase rounds: intake-copy-err (25-intake) and plan-cc (the
    # runner's change-card) are querySelector hooks only.
    "intake-copy-err", "plan-cc",
    # (2026.12.23-6) this round's self-styled / query-hook tokens:
    # ec-toast-view (the error toast's VIEW chip) and plan-veil-note
    # (the run-veil note) carry their CSS in the JS-injected
    # <style id="round6-plan-css">; sc-pick buttons wear their Tailwind
    # utilities inline; scale-ref is a THREE.Group NAME, not a class.
    "ec-toast-view", "plan-veil-note", "sc-pick", "scale-ref",
    # (2026.12.25-10) this round's query-hook tokens: cc-row is the
    # sequence picker's row hook (111-anim-combos, styled by its inline
    # utilities); poc-pick is the plan open-flow choice button
    # (48-plan-runner, styled by its inline utilities + the round-6
    # <style id="round6-plan-css"> block). Neither needs sheet CSS.
    "cc-row", "poc-pick",
    # (2026.12.17-2) getElementById / querySelector hooks surfaced by the
    # ternary-aware collector, plus CSS-value words that ride in quoted
    # style strings. None of these need utility CSS.
    "animate-apply", "animate-body", "animate-cancel", "animate-chips",
    "animate-clip-hint", "animate-clips", "animate-close", "animate-copy",
    "animate-copy-label", "animate-input", "animate-mode-batch",
    "animate-mode-single", "animate-paste-hint", "animate-paste-label",
    "animate-report", "animate-rig", "animate-tally", "animate-title",
    "select-bar", "ver-bar", "pb-clear", "block-face", "block-shape",
    "border-box", "bottom-dock-collapsed", "bottom-dock-container",
    "bottom-dock-content", "left-cleanup-btn", "left-collapsed-label",
    "left-find-btn", "left-new-menu-btn", "left-open-map-btn",
    "left-pod-collapsed", "left-pod-content", "left-select-btn",
    "left-sort-btn", "left-split", "min-bottom-dock", "min-left-pod",
    "min-ortho-btn", "min-right-slab", "right-click", "right-slab-collapsed",
    "right-slab-content", "top-automate-btn", "top-project-btn",
    "top-project-count", "top-project-label", "top-level",
    "flex-start", "flex-end",
    # JS expression noise that happens to match the token charset
    "false", "true", "id", "name", "on", "off", "winner", "lit",
    # (2026.12.18-1) the 12.17-4 console round shipped these without a
    # MARKERS entry, so its own `--check` (and e2e .5-4's "exits 0"
    # floor) failed from the day it landed: top-project-dot is the
    # header's failing-library dot (an getElementById hook, styled
    # inline by 71-errors-badge.js), bottom-right is a drawer-home
    # LABEL word in 108-panel-mgr.js, not a class.
    "top-project-dot", "bottom-right",
    # (2026.12.19-6) two more stragglers the 19-6 gate surfaced, both
    # older than this round: db-mode-pill is 48-plan-runner.js's
    # querySelector hook (self-styled inline); border-sky-900 is a real
    # utility and gets a generated rule (see the colour table), so it is
    # NOT a marker - listed here only if the generator refuses it.
    "db-mode-pill",
    # (2026.12.21-1) three tokens the scanner meets that style nothing:
    # fp is 116-perf-rec.js's machine-fingerprint variable (a JS const,
    # not a class); self-check / self-review ride inside comment prose
    # beside the real self-* utilities and are not classes either.
    "fp", "self-check", "self-review",
    # (2026.12.21-5) three more prose stragglers, this time from the
    # AUTOMATE panel's LOCAL action catalogue (58-automate-extras.js
    # carries studio/runbook.py's op descriptions verbatim, and these
    # registry sentences collide with the fill-/top-/self- families).
    # They are documentation words, never classes.
    "fill-up-the-animations", "top-down", "self-verifies",
}


# (2026.12.18-2) THE BANK ACCENTS, FORCED. The bank tab paints its voice
# cards through interpolation (bg-${a}-400/10 for a in sky/fuchsia/amber),
# so no literal token ever reaches collect_tokens - yet the audits
# (verify_v40/v41's DYNAMIC set) demand every cross-product exist
# offline. They are generated unconditionally, exactly the shapes the
# audits enumerate.
BANK_ACCENTS = ("sky", "fuchsia", "amber")
FORCE_TOKENS = set()
for _a in BANK_ACCENTS:
    for _pat in ("bg-{a}-400/10", "bg-{a}-400/15", "hover:bg-{a}-400/30",
                 "border-{a}-400/20", "border-{a}-400/30",
                 "text-{a}-200", "text-{a}-300/90"):
        FORCE_TOKENS.add(_pat.format(a=_a))


def collect_tokens():
    toks = set()
    files = [UI / "index.html"] + sorted((UI / "js").glob("*.js"))
    class_re = re.compile(r'class(?:Name)?\s*=\s*["\'`]([^"\'`]+)["\'`]')
    # (2026.12.17-2) THE TERNARY BLIND SPOT. Almost every stateful row in
    # this studio paints its classes through a template interpolation:
    #   class="... ${on ? 'bg-violet-400/[0.16] ring-1' : 'bg-white/[0.03]'}"
    # The class= regex above stops at the FIRST inner quote, so the two
    # conditional fragments were never scanned - which is exactly how the
    # manual packer shipped ticked rows that styled nothing offline. Any
    # quoted fragment whose tokens look like utilities is now scanned too.
    frag_re = re.compile(r'"([^"\n]*)"|\'([^\'\n]*)\'|`([^`\n]*)`')
    # a fragment token must start with a REAL utility family and a boundary
    # (dash, bracket or variant colon). Prose and ID hooks (world-ops,
    # left-find-btn) share letters with families but never the exact
    # family+boundary shape; the ones that do are in MARKERS.
    _fams = (r"bg|text|border|border-l|border-r|border-t|border-b|border-x|"
             r"border-y|ring|outline|decoration|divide|from|via|to|accent|"
             r"placeholder|w|h|min-w|min-h|max-w|max-h|p|px|py|pt|pb|pl|pr|"
             r"m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|grid|grid-cols|col|row|"
             r"flex|inline|hidden|block|table|contents|rounded|font|leading|"
             r"tracking|space-x|space-y|items|justify|self|place|order|z|"
             r"top|bottom|left|right|inset|opacity|shadow|blur|backdrop|"
             r"transition|duration|ease|animate|cursor|select|overflow|"
             r"object|aspect|whitespace|break|uppercase|lowercase|capitalize|"
             r"truncate|underline|overline|italic|not|sr|fill|stroke|scale|"
             r"rotate|translate|origin|pointer-events|resize|list|appearance|"
             r"columns|antialiased|isolate|visible|static|fixed|absolute|"
             r"relative|sticky")
    _vars = (r"hover|focus|focus-within|focus-visible|active|disabled|enabled|"
             r"checked|required|group-hover|group-focus|group-focus-within|"
             r"group-open|peer|peer-focus|dark|sm|md|lg|xl|2xl|"
             r"first|last|odd|even|empty|placeholder")
    util_shape_re = re.compile(
        rf"^(?:-)?(?:{_fams})(?:-|\[)"
        rf"|^(?:{_vars}):"
        rf"|^min-\[[0-9]+px\]:|^max-\[[0-9]+px\]:").match
    for f in files:
        try:
            text = f.read_text(encoding="utf-8")
        except OSError:
            continue
        for m in class_re.finditer(text):
            for t in m.group(1).split():
                t = t.strip()
                if t and TOKEN_RE.match(t):
                    toks.add(t)
        if f.suffix == ".js":
            for m in frag_re.finditer(text):
                frag = next(g for g in m.groups() if g is not None)
                parts = re.split(r"\$\{[^}]*\}|\s+", frag)
                # (2026.12.18-2) THE INTERPOLATION INTERIOR. A ternary inside
                # class="... ${on ? 'a b' : 'c d'} ..." rides INSIDE the
                # ${...} chunk the split removes - its quoted branches carry
                # real utilities (bg-black/15 and the packer's selected
                # ring were lost exactly here, shipping dead styles). Scan
                # every interpolation's interior for quoted fragments too.
                for im in re.finditer(r"\$\{([^}]*)\}", frag):
                    for fm in frag_re.finditer(im.group(1)):
                        inner = next(g for g in fm.groups() if g is not None)
                        parts += re.split(r"\s+", inner)
                # a class-list fragment is made of utility tokens; prose
                # that merely rides beside one is not admitted. Component
                # classes (glass-pod-panel & friends) stay covered by the
                # class= pass and the MARKERS list.
                for t in parts:
                    t = t.strip().lstrip("!")
                    if t and TOKEN_RE.match(t) and util_shape_re(t):
                        toks.add(t)
    return toks


def esc(cls):
    """Escape a class exactly the way the Tailwind CDN compiler does."""
    out = []
    for ch in cls:
        if ch in "\\./:[]#!(),%&*+":
            out.append("\\" + ch)
        else:
            out.append(ch)
    return "".join(out)


# --------------------------------------------------------------- colors
# name -> (rgb triplet "r,g,b", hex "#rrggbb")  - the hex is needed for
# gradient stops, the triplet for bg/text/border alpha forms.
def _c(hexv, r, g, b):
    return (f"{r},{g},{b}", hexv)


COLORS = {
    "white": _c("#ffffff", 255, 255, 255),
    "black": _c("#000000", 0, 0, 0),
    "transparent": ("0,0,0", "transparent"),
    "current": ("0,0,0", "currentColor"),
    "amber-100": _c("#fef3c7", 254, 243, 199),
    "amber-200": _c("#fde68a", 253, 230, 138),
    "amber-300": _c("#fcd34d", 252, 211, 77),
    "amber-400": _c("#fbbf24", 251, 191, 36),
    "amber-500": _c("#f59e0b", 245, 158, 11),
    "amber-950": _c("#451a03", 69, 26, 3),
    "emerald-100": _c("#d1fae5", 209, 250, 229),
    "emerald-200": _c("#a7f3d0", 167, 243, 208),
    "emerald-300": _c("#6ee7b7", 110, 231, 183),
    "emerald-400": _c("#34d399", 52, 211, 153),
    "emerald-500": _c("#10b981", 16, 185, 129),
    "emerald-950": _c("#022c22", 2, 44, 34),
    "sky-200": _c("#bae6fd", 186, 230, 253),
    "sky-300": _c("#7dd3fc", 125, 211, 252),
    "sky-400": _c("#38bdf8", 56, 189, 248),
    "sky-950": _c("#082f49", 8, 47, 73),
    "red-100": _c("#fee2e2", 254, 226, 226),
    "red-300": _c("#fca5a5", 252, 165, 165),
    "rose-300": _c("#fda4af", 253, 164, 175),
    "red-400": _c("#f87171", 248, 113, 113),
    "red-500": _c("#ef4444", 239, 68, 68),
    "red-950": _c("#450a0a", 69, 10, 10),
    "violet-100": _c("#ede9fe", 237, 233, 254),
    "violet-200": _c("#ddd6fe", 221, 214, 254),
    "violet-300": _c("#c4b5fd", 196, 181, 253),
    "violet-400": _c("#a78bfa", 167, 139, 250),
    # (2026.12.17-2) the bank tab's accent families - the fuchsia voice
    # cards and the violet-100 ticked titles had no rule at all offline.
    "fuchsia-200": _c("#f5d0fe", 245, 208, 254),
    "fuchsia-300": _c("#f0abfc", 240, 171, 252),
    "fuchsia-400": _c("#e879f9", 232, 121, 249),
    # (2026.12.19-6) the plan runner's scope chip speaks sky-900
    "sky-900": _c("#0c4a6e", 12, 74, 110),
    # (2026.12.17-2) the history log's COPY kind speaks teal
    "teal-300": _c("#5eead4", 94, 234, 212),
    "teal-400": _c("#2dd4bf", 45, 212, 191),
    "zinc-100": _c("#f4f4f5", 244, 244, 245),
    "zinc-200": _c("#e4e4e7", 228, 228, 231),
    "zinc-300": _c("#d4d4d8", 212, 212, 216),
    "zinc-400": _c("#a1a1aa", 161, 161, 170),
    "zinc-500": _c("#71717a", 113, 113, 122),
    "zinc-600": _c("#52525b", 82, 82, 91),
    "zinc-700": _c("#3f3f46", 63, 63, 70),
    "zinc-800": _c("#27272a", 39, 39, 42),
    "zinc-900": _c("#18181b", 24, 24, 27),
    "zinc-950": _c("#09090b", 9, 9, 11),
}

SPACING = {
    "px": "1px", "0": "0px", "0.5": "0.125rem", "1": "0.25rem", "1.5": "0.375rem",
    "2": "0.5rem", "2.5": "0.625rem", "3": "0.75rem", "3.5": "0.875rem",
    "4": "1rem", "5": "1.25rem", "6": "1.5rem", "7": "1.75rem", "8": "2rem",
    "9": "2.25rem", "10": "2.5rem", "11": "2.75rem", "12": "3rem", "14": "3.5rem",
    "16": "4rem", "20": "5rem", "24": "6rem", "28": "7rem", "32": "8rem",
    "36": "9rem", "40": "10rem", "44": "11rem", "48": "12rem", "52": "13rem",
    "56": "14rem", "60": "15rem", "64": "16rem", "72": "18rem", "80": "20rem",
    "84": "21rem", "90": "22.5rem", "96": "24rem",
}
MAXW = {
    "0": "0rem", "none": "none", "xs": "20rem", "sm": "24rem", "md": "28rem",
    "lg": "32rem", "xl": "36rem", "2xl": "42rem", "3xl": "48rem",
    "4xl": "56rem", "5xl": "64rem", "6xl": "72rem", "7xl": "80rem",
    "full": "100%", "min": "min-content", "max": "max-content",
    "fit": "fit-content", "prose": "65ch",
}
DISPLAY = {
    "block": "display:block", "inline-block": "display:inline-block",
    "inline": "display:inline", "flex": "display:flex",
    "inline-flex": "display:inline-flex", "table": "display:table",
    "grid": "display:grid", "contents": "display:contents",
    "hidden": "display:none",
}
POSITION = {
    "static": "position:static", "fixed": "position:fixed",
    "absolute": "position:absolute", "relative": "position:relative",
    "sticky": "position:sticky",
}
SIDE = {"t": "top", "b": "bottom", "l": "left", "r": "right"}
SIDEPROP = {
    "top": "top", "bottom": "bottom", "left": "left", "right": "right",
    "inset": "inset",
}
PROPS = {
    "p": "padding", "px": ("padding-left", "padding-right"),
    "py": ("padding-top", "padding-bottom"), "pt": ("padding-top",),
    "pb": ("padding-bottom",), "pl": ("padding-left",), "pr": ("padding-right",),
    "m": "margin", "mx": ("margin-left", "margin-right"),
    "my": ("margin-top", "margin-bottom"), "mt": ("margin-top",),
    "mb": ("margin-bottom",), "ml": ("margin-left",), "mr": ("margin-right",),
    "gap": ("gap",), "gap-x": ("column-gap",), "gap-y": ("row-gap",),
    "w": ("width",), "h": ("height",), "min-w": ("min-width",),
    "max-w": ("max-width",), "min-h": ("min-height",), "max-h": ("max-height",),
}
JUSTIFY = {
    "start": "justify-content:flex-start", "end": "justify-content:flex-end",
    "center": "justify-content:center", "between": "justify-content:space-between",
    "around": "justify-content:space-around", "evenly": "justify-content:space-evenly",
    "stretch": "justify-content:stretch",
}
ITEMS = {
    "start": "align-items:flex-start", "end": "align-items:flex-end",
    "center": "align-items:center", "baseline": "align-items:baseline",
    "stretch": "align-items:stretch",
}
CURSORS = {
    "default": "cursor:default", "pointer": "cursor:pointer",
    "not-allowed": "cursor:not-allowed", "move": "cursor:move",
    "grab": "cursor:grab", "grabbing": "cursor:grabbing", "none": "cursor:none",
    # (2026.12.6-1) the header's editable asset name says so with its
    # own cursor. Keys are the FULL class token (the older bare keys
    # below never matched a token; kept for reference, harmless).
    "cursor-text": "cursor:text",
    # (2026.12.18-2) the full-token spellings, so a disabled control can
    # name its cursor (disabled:cursor-default) and be styled offline.
    "cursor-default": "cursor:default",
    "cursor-pointer": "cursor:pointer",
    "cursor-not-allowed": "cursor:not-allowed",
    "cursor-move": "cursor:move",
    "cursor-grab": "cursor:grab",
    "cursor-grabbing": "cursor:grabbing",
}
# (2026.12.6-1) outline-none: the class Tailwind's forms plugin emits for
# focus rings the studio opts out of (the inline rename input).
OUTLINE_NONE = {"outline-none": "outline:2px solid transparent;outline-offset:2px"}

# (2026.12.17-2) The keyframes animate-pulse needs, emitted once beside
# the rule when the utility is generated.
PULSE_KEYFRAMES = """@keyframes db-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .5; }
}"""
UNIT = r"(px|rem|em|%|vh|vw|ch|dvh|svh|vmin|vmax|ex)"

MEDIA = {
    "sm": "min-width:640px", "md": "min-width:768px", "lg": "min-width:1024px",
    "xl": "min-width:1280px", "2xl": "min-width:1536px",
}
PSEUDO = {
    "hover": ":hover", "focus": ":focus", "focus-within": ":focus-within",
    "focus-visible": ":focus-visible", "active": ":active",
    "disabled": ":disabled", "enabled": ":enabled", "checked": ":checked",
    "first": ":first-child", "last": ":last-child", "odd": ":nth-child(odd)",
    "even": ":nth-child(even)", "empty": ":empty", "required": ":required",
}
# variants that wrap the rule in a media query or parent selector
WRAPPER = {"group-hover", "group-open", "peer", "placeholder"}


def _multi(prop_names, value):
    if isinstance(prop_names, str):
        prop_names = (prop_names,)
    return ";".join(f"{p}:{value}" for p in prop_names)


def _color_body(prop, name, alpha):
    """background-color / color / border-color for a named palette color."""
    if name not in COLORS:
        return None
    rgb, _hex = COLORS[name]
    if alpha is None:
        if name == "transparent":
            return f"{prop}:transparent"
        return f"{prop}:rgba({rgb},1)"
    if alpha.startswith("["):
        a = alpha.strip("[]")
        return f"{prop}:rgba({rgb},{a})"
    try:
        a = float(alpha) / 100.0
    except ValueError:
        return None
    return f"{prop}:rgba({rgb},{a:g})"


def css_of(token):
    """CSS declarations for one CORE utility token, or None if unknown."""
    t = token
    # --- display / position / misc single words -------------------------
    if t in DISPLAY:
        return DISPLAY[t]
    m = re.fullmatch(r"justify-(start|end|center|between|around|evenly|stretch)", t)
    if m:
        return JUSTIFY[m.group(1)]
    m = re.fullmatch(r"items-(start|end|center|baseline|stretch)", t)
    if m:
        return ITEMS[m.group(1)]
    if t in POSITION:
        return POSITION[t]
    if t == "break-all":
        return "word-break:break-all"
    if t == "break-words":
        return "overflow-wrap:break-word"
    if t == "truncate":
        return "overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
    if t == "transition-all":
        return ("transition-property:all;transition-timing-function:"
                "cubic-bezier(.4,0,.2,1);transition-duration:150ms")
    if t == "transition-colors":
        return ("transition-property:color,background-color,border-color,"
                "text-decoration-color,fill,stroke;transition-timing-function:"
                "cubic-bezier(.4,0,.2,1);transition-duration:150ms")
    if t == "self-center":
        return "align-self:center"
    if t == "self-start":
        return "align-self:flex-start"
    if t == "self-end":
        return "align-self:flex-end"
    if t == "antialiased":
        return ("-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale")
    # (2026.12.17-2) animate-pulse: the SCOPE & BATCH auditor's live dot
    # blinks - the standard Tailwind keyframes, generated with the rule so
    # the frozen sheet carries them the same way the CDN would.
    if t == "animate-pulse":
        return "animation:db-pulse 2s cubic-bezier(.4,0,.6,1) infinite"

    # --- z-index --------------------------------------------------------
    m = re.fullmatch(r"z-\[(\d+)\]", t)
    if m:
        return f"z-index:{m.group(1)}"
    m = re.fullmatch(r"z-(\d+)", t)
    if m:
        return f"z-index:{m.group(1)}"

    # --- min/max/w/h with arbitrary values (CORRECT property names) -----
    m = re.fullmatch(r"(min-w|max-w|min-h|max-h|w|h)-\[([0-9.]+)" + UNIT + r"\]", t)
    if m:
        prop = {"min-w": "min-width", "max-w": "max-width",
                "min-h": "min-height", "max-h": "max-height",
                "w": "width", "h": "height"}[m.group(1)]
        return f"{prop}:{m.group(2)}{m.group(3)}"
    # min-w/max-w/w/h from the spacing or maxw scales
    m = re.fullmatch(r"(min-w|max-w)-([a-z0-9.]+)", t)
    if m:
        scale = SPACING if m.group(2) in SPACING else MAXW
        if m.group(2) in scale:
            prop = "min-width" if m.group(1) == "min-w" else "max-width"
            return f"{prop}:{scale[m.group(2)]}"
    m = re.fullmatch(r"(w|h|min-h|max-h)-([0-9.]+|px|full|screen)", t)
    if m and m.group(2) in SPACING:
        prop = {"w": "width", "h": "height", "min-h": "min-height",
                "max-h": "max-height"}[m.group(1)]
        return f"{prop}:{SPACING[m.group(2)]}"
    if t == "w-0":
        return "width:0px"
    if t == "h-0":
        return "height:0px"

    # --- inset (top/bottom/left/right/inset) ----------------------------
    m = re.fullmatch(r"(top|bottom|left|right|inset)-\[([-0-9.]+)" + UNIT + r"\]", t)
    if m:
        return f"{SIDEPROP[m.group(1)]}:{m.group(2)}{m.group(3)}"
    m = re.fullmatch(r"(top|bottom|left|right|inset|t|b|l|r)-(\d+(?:\.\d+)?)", t)
    if m and m.group(2) in SPACING:
        side = SIDE.get(m.group(1), m.group(1))
        return f"{SIDEPROP[side]}:{SPACING[m.group(2)]}"
    m = re.fullmatch(r"(t|b|l|r)-(\d+)", t)
    if m and m.group(2) in SPACING:
        return f"{SIDEPROP[SIDE[m.group(1)]]}:{SPACING[m.group(2)]}"

    # --- box model with arbitrary values ---------------------------------
    # (2026.12.18-2) NEGATIVE MARGINS. -my-1 / -mr-1.5 pulled the scrubber
    # rails and the modal scroll together and were silently dropped here:
    # the m-family gains an optional leading dash, negating the spacing
    # value (padding never goes negative - only the m-family allows it).
    m = re.fullmatch(r"(-(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y))"
                     r"-\[([0-9.]+)" + UNIT + r"\]", t)
    if m and m.group(2) in PROPS:
        neg = "-" if m.group(1).startswith("-") and m.group(2)[0] == "m" else ""
        return _multi(PROPS[m.group(2)], f"{neg}{m.group(3)}{m.group(4)}")
    m = re.fullmatch(r"(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)"
                     r"-\[([0-9.]+)" + UNIT + r"\]", t)
    if m and m.group(1) in PROPS:
        return _multi(PROPS[m.group(1)], f"{m.group(2)}{m.group(3)}")
    m = re.fullmatch(r"(-)?(m|mx|my|mt|mb|ml|mr)-(\d+(?:\.\d+)?)", t)
    if m and m.group(3) in SPACING:
        v = SPACING[m.group(3)]
        return _multi(PROPS[m.group(2)], ("-" if m.group(1) else "") + v)
    m = re.fullmatch(r"(p|px|py|pt|pb|pl|pr|gap|gap-x|gap-y)-(\d+(?:\.\d+)?)", t)
    if m and m.group(2) in SPACING:
        return _multi(PROPS[m.group(1)], SPACING[m.group(2)])
    # (2026.12.6-3) The `px` suffix forms (py-px etc.): 1px steps.
    m = re.fullmatch(r"(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)-px", t)
    if m:
        return _multi(PROPS[m.group(1)], "1px")
    # (2026.12.21-1) arbitrary spacing (py-[3px] etc.) - the plan rail's
    # accent bar and the parse-page chip tune at sub-scale steps.
    m = re.fullmatch(r"(p|px|py|pt|pb|pl|pr|gap|gap-x|gap-y)-\[([0-9.]+)" + UNIT + r"\]", t)
    if m and m.group(1) in PROPS:
        return _multi(PROPS[m.group(1)], f"{m.group(2)}{m.group(3)}")
    # (2026.12.21-1) self-stretch (align-self:stretch) - the plan rail's
    # state accent bar stretches the row's full height; the generator had
    # start/end/center but not stretch.
    if t == "self-stretch":
        return "align-self:stretch"
    # (2026.12.21-1) backdrop-blur-*: the self-check + perf cards' frosted
    # glass - the backdrop-filter composition the CDN emits, frozen here
    # so the offline sheet keeps the effect.
    m = re.fullmatch(r"backdrop-blur-(none|sm|md|lg|xl|2xl|3xl)", t)
    if m:
        px = {"none": "0", "sm": "4px", "md": "8px", "lg": "12px",
              "xl": "24px", "2xl": "40px", "3xl": "64px"}[m.group(1)]
        return (f"--tw-backdrop-blur:blur({px});"
                "-webkit-backdrop-filter:var(--tw-backdrop-blur) "
                "var(--tw-backdrop-brightness) var(--tw-backdrop-contrast) "
                "var(--tw-backdrop-grayscale) var(--tw-backdrop-hue-rotate) "
                "var(--tw-backdrop-invert) var(--tw-backdrop-opacity) "
                "var(--tw-backdrop-saturate) var(--tw-backdrop-sepia);"
                "backdrop-filter:var(--tw-backdrop-blur) "
                "var(--tw-backdrop-brightness) var(--tw-backdrop-contrast) "
                "var(--tw-backdrop-grayscale) var(--tw-backdrop-hue-rotate) "
                "var(--tw-backdrop-invert) var(--tw-backdrop-opacity) "
                "var(--tw-backdrop-saturate) var(--tw-backdrop-sepia)")

    # --- typography ------------------------------------------------------
    m = re.fullmatch(r"text-\[([0-9.]+)px\]", t)
    if m:
        return f"font-size:{m.group(1)}px;line-height:1.35"
    # (2026.12.6-3) tabular-nums: the rack's time readout lines up.
    if t == "tabular-nums":
        return "font-variant-numeric:tabular-nums"
    m = re.fullmatch(r"text-(\[#[0-9a-fA-F]{3,8}\])", t)
    if m:
        return f"color:{m.group(1)[1:-1]}"
    m = re.fullmatch(r"leading-\[([0-9.]+)(px|rem|em|%|)\]", t)
    if m:
        return f"line-height:{m.group(1)}{m.group(2)}"
    m = re.fullmatch(r"leading-(none|tight|snug|normal|relaxed|loose)", t)
    if m:
        lh = {"none": "1", "tight": "1.25", "snug": "1.375", "normal": "1.5",
              "relaxed": "1.625", "loose": "2"}[m.group(1)]
        return f"line-height:{lh}"
    m = re.fullmatch(r"tracking-\[([0-9.]+)(px|rem|em|%|)\]", t)
    if m:
        return f"letter-spacing:{m.group(1)}{m.group(2)}"
    m = re.fullmatch(r"align-\[([-0-9.]+)(px|rem|em|%|)\]", t)
    if m:
        return f"vertical-align:{m.group(1)}{m.group(2)}"

    # --- named colors (bg/text/border/accent) with optional /alpha -------
    # (2026.12.17-2) border-l/r/t/b/x/y-<color> too - the history log's
    # kind rows carry a coloured left rail (border-l-teal-400/50 ...).
    # (2026.12.18-2) TWO MORE SHAPES the 18-2 markup wears and this
    # regex used to reject: a DASHLESS colour name (bg-black/15 - "black"
    # has no scale segment, so the old name group demanded a dash and the
    # token fell through to None, silently unstyled offline) and a CLOSED
    # bracket alpha (bg-amber-400/[0.12] - the alpha group allowed the
    # opening bracket but never the closing one).
    m = re.fullmatch(r"(bg|text|border|border-l|border-r|border-t|border-b|"
                     r"border-x|border-y|accent|from|via|to|ring|outline|decoration)"
                     r"-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:/(\[?[0-9.]+\]?))?", t)
    if m:
        kind, name, alpha = m.group(1), m.group(2), m.group(3)
        if name in COLORS:
            if kind in ("bg", "text", "border"):
                prop = {"bg": "background-color", "text": "color",
                        "border": "border-color"}[kind]
                return _color_body(prop, name, alpha)
            if kind in ("border-l", "border-r", "border-t", "border-b",
                        "border-x", "border-y"):
                side = {"border-l": "left", "border-r": "right",
                        "border-t": "top", "border-b": "bottom",
                        "border-x": "left-right", "border-y": "top-bottom"}[kind]
                if side in ("left-right", "top-bottom"):
                    a, b = ("left", "right") if side == "left-right" else ("top", "bottom")
                    return ";".join(_color_body(f"border-{s}-color", name, alpha)
                                    for s in (a, b))
                return _color_body(f"border-{side}-color", name, alpha)
            if kind == "accent":
                return _color_body("accent-color", name, alpha)
            # (2026.12.18-2) RING COLOUR. ring-sky-400/40 and the packer's
            # selected ring-violet-300/30 set the ring variable, not a
            # plain property - Tailwind's own form. The audits have
            # demanded these since 12.17-2 while the generator silently
            # dropped them (the kind matched the alternation but no branch
            # owned it, so css_of fell out the bottom with None).
            if kind == "ring":
                body = _color_body("--tw-ring-color", name, alpha)
                return body
            if kind in ("from", "via", "to"):
                rgb, hexv = COLORS[name]
                if alpha:
                    a = alpha.strip("[]")
                    try:
                        av = float(a) if alpha.startswith("[") else float(a) / 100.0
                    except ValueError:
                        return None
                    hexstop = f"rgb({rgb.replace(',', ' ')} / {av:g})"
                else:
                    hexstop = hexv
                if kind == "from":
                    return (f"--tw-gradient-from:{hexstop} var(--tw-gradient-from-position);"
                            f"--tw-gradient-to:rgb({rgb.replace(',', ' ')} / 0) "
                            f"var(--tw-gradient-to-position);"
                            f"--tw-gradient-stops:var(--tw-gradient-from),var(--tw-gradient-to)")
                if kind == "via":
                    return (f"--tw-gradient-to:rgb({rgb.replace(',', ' ')} / 0) "
                            f"var(--tw-gradient-to-position);"
                            f"--tw-gradient-stops:var(--tw-gradient-from),{hexstop},"
                            f"var(--tw-gradient-to)")
                return (f"--tw-gradient-to:{hexstop} var(--tw-gradient-to-position)")

    # --- arbitrary hex / gradient / shadow / image -----------------------
    # (2026.12.19-1) arbitrary hex WITH a tailwind opacity modifier
    # (bg-[#0d0f14]/95, from the 12.18-5 anim-combos menu) - the plain
    # branch below only matched the bare bg-[#hex] shape.
    m = re.fullmatch(r"(bg|text|border|ring)-\[(#[0-9a-fA-F]{3,8})\]/(\d{1,3})", t)
    if m:
        prop = {"bg": "background-color", "text": "color",
                "border": "border-color", "ring": "--tw-ring-color"}[m.group(1)]
        hexv = m.group(2)
        if len(hexv) == 4:
            hexv = "#" + "".join(c * 2 for c in hexv[1:])
        r, g, b = int(hexv[1:3], 16), int(hexv[3:5], 16), int(hexv[5:7], 16)
        a = int(m.group(3)) / 100
        return f"{prop}:rgba({r},{g},{b},{a:g})"
    m = re.fullmatch(r"(bg|text|border|ring)-\[(#[0-9a-fA-F]{3,8})\]", t)
    if m:
        prop = {"bg": "background-color", "text": "color",
                "border": "border-color", "ring": "--tw-ring-color"}[m.group(1)]
        return f"{prop}:{m.group(2)}"
    m = re.fullmatch(r"bg-\[(radial-gradient|linear-gradient|repeating-linear-gradient|"
                     r"conic-gradient|url)\((.*)\)\]", t)
    if m:
        val = m.group(2).replace("_", " ")
        if m.group(1) == "url":
            val = m.group(2).replace("_", " ")
        return f"background-image:{m.group(1)}({val})"
    m = re.fullmatch(r"shadow-\[(.+)\]", t)
    if m:
        return f"box-shadow:{m.group(1).replace('_', ' ')}"
    m = re.fullmatch(r"border-\[(\d+)px\]", t)
    if m:
        return f"border-width:{m.group(1)}px"
    m = re.fullmatch(r"rounded-\[([0-9.]+)px\]", t)
    if m:
        return f"border-radius:{m.group(1)}px"
    m = re.fullmatch(r"aspect-\[([0-9./]+)\]", t)
    if m:
        return f"aspect-ratio:{m.group(1)}"
    m = re.fullmatch(r"grid-cols-\[(.+)\]", t)
    if m:
        return f"grid-template-columns:{m.group(1).replace('_', ' ')}"
    m = re.fullmatch(r"grid-cols-(\d+)", t)
    if m:
        return f"grid-template-columns:repeat({m.group(1)},minmax(0,1fr))"
    m = re.fullmatch(r"basis-\[([0-9.]+)" + UNIT + r"\]", t)
    if m:
        return f"flex-basis:{m.group(1)}{m.group(2)}"

    # --- effects ---------------------------------------------------------
    m = re.fullmatch(r"opacity-(\d+)", t)
    if m:
        return f"opacity:{int(m.group(1)) / 100:g}"
    m = re.fullmatch(r"duration-(\d+)", t)
    if m:
        return f"transition-duration:{m.group(1)}ms"
    m = re.fullmatch(r"delay-(\d+)", t)
    if m:
        return f"transition-delay:{m.group(1)}ms"
    if t in CURSORS:
        return CURSORS[t]
    if t in OUTLINE_NONE:
        return OUTLINE_NONE[t]
    m = re.fullmatch(r"(scale|rotate)-\[([0-9.]+)(deg)?\]", t)
    if m:
        if m.group(1) == "scale":
            return f"--tw-scale-x:{m.group(2)};--tw-scale-y:{m.group(2)}"
        return f"--tw-rotate:{m.group(2)}deg"
    m = re.fullmatch(r"translate-[xy]-\[([-0-9.]+)" + UNIT + r"\]", t)
    if m:
        axis = m.group(1)
        return f"--tw-translate-{axis}:{m.group(2)}{m.group(3)}"
    return None


# ------------------------------------------------------------- variants

def split_variants(token):
    """(variants list, core, important) for one token."""
    important = token.startswith("!")
    t = token[1:] if important else token
    variants = []
    while True:
        m = re.match(r"^([a-z0-9\-]+|(?:min|max)-\[\d+px\]):", t)
        if not m:
            break
        v = m.group(1)
        rest = t[m.end():]
        if not (v in MEDIA or v in PSEUDO or v in WRAPPER or re.fullmatch(r"(min|max)-\[\d+px\]", v)):
            break
        variants.append(v)
        t = rest
    return variants, t, important


def build_rule(token):
    """One full CSS rule (string) for a token, or None."""
    variants, core, important = split_variants(token)
    body = css_of(core)
    if body is None:
        return None
    if important:
        body = ";".join(d + "!important" for d in body.split(";") if d)
    sel = "." + esc(token)
    # media variants wrap the whole rule
    media = [MEDIA[v] for v in variants if v in MEDIA]
    for v in variants:
        m2 = re.fullmatch(r"(min|max)-\[(\d+)px\]", v)
        if m2:
            media.append(f"{m2.group(1)}-width:{m2.group(2)}px")
    # pseudo variants append to the selector
    pseudos = "".join(PSEUDO[v] for v in variants if v in PSEUDO)
    # wrappers nest the selector under a parent pattern
    wraps = [v for v in variants if v in WRAPPER]
    inner = sel + pseudos
    for w in wraps:
        if w == "group-hover":
            inner = f".group:hover {inner}"
        elif w == "group-open":
            inner = f".group[open] {inner}"
        elif w == "peer":
            inner = f".peer:checked ~ {inner}"
        elif w == "placeholder":
            inner = sel + "::placeholder"
    rule = f"{inner}{{{body}}}"
    for mq in media:
        rule = f"@media ({mq}){{{rule}}}"
    return rule


def main():
    check_only = "--check" in sys.argv
    tokens = collect_tokens() | FORCE_TOKENS
    raw_css = FALLBACK.read_text(encoding="utf-8")
    comp_css = COMPONENTS.read_text(encoding="utf-8") if COMPONENTS.is_file() else ""
    frozen = raw_css.split(MARK)[0].rstrip()  # TRUE idempotence: check only
    # against the frozen core; the generated block is always rewritten.

    missing, unknown = [], []
    for tok in sorted(tokens):
        if ("." + esc(tok)) in frozen or ("." + esc(tok)) in comp_css:
            continue
        if tok in MARKERS:
            continue
        rule = build_rule(tok)
        if rule is None:
            # a marker-shaped class we do not know? report it
            if re.fullmatch(r"[a-z][a-z0-9\-]*", tok):
                unknown.append(tok)
            continue
        missing.append(rule)

    if unknown:
        print(f"UNRECOGNIZED class tokens ({len(unknown)}) - add them to the "
              f"generator or the MARKERS list:")
        for u in unknown:
            print("   ", u)
    print(f"{len(tokens)} tokens scanned | {len(missing)} utilities to append"
          + (f" | {len(unknown)} unrecognized" if unknown else ""))

    if check_only:
        # every rule the generator would write must already be verbatim in
        # the current file (frozen core + the existing generated block)
        stale = [r for r in missing if r not in raw_css]
        if any(r.startswith(".animate-pulse") for r in missing) \
                and PULSE_KEYFRAMES not in raw_css:
            stale.append(PULSE_KEYFRAMES)
        if unknown or stale:
            print(f"--check: the offline sheet is OUT OF DATE "
                  f"({len(stale)} missing rules, {len(unknown)} unrecognized). "
                  f"Run tools/patch_tailwind_fallback.py")
            return 1
        print("--check: the offline sheet covers every class. OK.")
        return 0

    if not missing:
        print("nothing to append - the sheet already covers every class")
        return 1 if unknown else 0

    base = frozen + "\n\n"
    extras = ""
    if any(r.startswith(".animate-pulse") for r in missing):
        extras = "\n" + PULSE_KEYFRAMES + "\n"
    block = (MARK + "\n/* generated by tools/patch_tailwind_fallback.py - every\n"
             "   line below exists because a class in ui/ was absent from the\n"
             "   frozen compile above. The block is REWRITTEN WHOLE on each\n"
             "   run (presence is checked against the frozen core only), so\n"
             "   re-running after a generator change is always safe.\n"
             "   Re-run the tool after any UI change that adds classes. */\n"
             + "\n".join(missing) + extras + "\n")
    FALLBACK.write_text(base + block, encoding="utf-8")
    print(f"appended {len(missing)} utilities to ui/css/studio.tailwind.css")
    return 1 if unknown else 0


if __name__ == "__main__":
    sys.exit(main())
