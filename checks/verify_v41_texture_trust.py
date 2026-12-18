#!/usr/bin/env python3
"""verify_v41 — the 2026.12.17-3 texture-trust round.

The operator's four complaints, each verified at the root:

  1.  THE POPUP SPEAKS ONLY WHEN SPOKEN TO - the update-the-unmapped
      ask has exactly ONE trigger left (the db:texconfig event a texture
      configuration save dispatches); the boot, post-intake and
      post-import asks are gone from the source, and so is the
      unmappedAskedSig bookkeeping.
  2.  THE SELECTION TRAVELS - BATCH PROCESSES' MAP TEXTURES passes its
      model ids to openBatchMapping(), which lands them ticked; TICK
      ALL / NONE and the live ticked count exist; BUILD JSON warns
      about ticked-but-"no change" rows.
  3.  THE ASK FOLLOWS THE TICKS - COPY THE ASK passes the modal's own
      ids into slotmapPromptFor(ids); a live coverage note repaints on
      every change; live: the server's prompt names EXACTLY the ids it
      is handed and nothing else.
  4.  THE FOLDER LIST IS THE WHOLE TREE - texture_scopes() returns
      every ANCESTOR with direct + at-or-under counts, root-first, and
      every picker says what the list's membership rule is. Live: a
      texture three folders deep lists all three ancestors.

Plus the frozen-sheet CSS audit for the round's new markup (the fence
the 12.17-2 round installed - markup the sheet lacks fails here, not
in front of the operator).

Run against a live server:  python3 checks/verify_v41_texture_trust.py 8766
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui"
B = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8766")
PASS, FAIL = [], []


def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"   {extra}" if extra and not cond else ""))
    (PASS if cond else FAIL).append(label)


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


# =====================================================================
print("== 1. the passive asks are gone ==")
boot = read("ui/js/45-boot.js")
intake = read("ui/js/25-intake.js")
texlib = read("ui/js/40-texture-library.js")
bm = read("ui/js/54-batch-mapping.js")
sd = read("ui/js/44-slotmap-doors.js")
selb = read("ui/js/70-selbatch.js")
tb = read("ui/js/96-texbind.js")
sp = read("ui/js/79-settings-page.js")
sdef = read("ui/js/47-scoped-defaults.js")

check("boot: no unmapped ask on startup", "bmUnmappedCheck" not in boot)
check("boot: the removal is documented at the site",
      "THE BOOT ASK IS GONE" in boot)
check("intake: no ask after filing documents", "bmUnmappedCheck" not in intake)
check("texlib: no ask after importing textures", "bmUnmappedCheck" not in texlib)

sig_everywhere = ""
for f in sorted(UI.glob("js/*.js")):
    if "unmappedAskedSig" in f.read_text(encoding="utf-8"):
        sig_everywhere += f.name + " "
check("the unmappedAskedSig bookkeeping is deleted everywhere",
      sig_everywhere == "", sig_everywhere)

# =====================================================================
print("\n== 2. one trigger: db:texconfig ==")
check("the listener is the only ask path",
      "window.addEventListener('db:texconfig'" in bm
      and "bmUnmappedAskAfterConfigChange" in bm)
check("the quiet check never asks by itself",
      "async function bmUnmappedCheck()" in bm
      and "opts" not in bm.split("async function bmUnmappedCheck()")[1].split("\n}")[0])
check("the ask names the configuration that triggered it",
      "You just updated" in bm and "detail.label" in bm)
dispatchers = 0
for name, src in (("96-texbind", tb), ("44-slotmap-doors", sd),
                  ("79-settings-page", sp), ("47-scoped-defaults", sdef)):
    n = src.count("new CustomEvent('db:texconfig'")
    dispatchers += n
    check(f"{name}: dispatches on its configuration writes", n >= 1, str(n))
check("the bindings studio dispatches on all three of its writes",
      tb.count("new CustomEvent('db:texconfig'") == 3,
      str(tb.count("new CustomEvent('db:texconfig'")))
check("the settings AI round dispatches only for slotBindings rows",
      "'slotbindings'" in sp)

# =====================================================================
print("\n== 3. the selection travels ==")
check("BATCH PROCESSES passes its model ids to MAP TEXTURES",
      "openBatchMapping(models)" in selb)
check("openBatchMapping takes the ids",
      "async function openBatchMapping(presetIds)" in bm)
check("the ids land ticked",
      "want.has(a.id)" in bm and "a.include = true" in bm)
check("the library selection is the fallback",
      "(state.selection || []).filter" in bm.split("const preset")[1].split("if (preset.length)")[0])
check("TICK ALL / NONE exist in the toolbar",
      'id="bm-tick-all"' in bm and 'id="bm-tick-none"' in bm)
check("the header counts the ticked set live", "${ticked} ticked" in bm)
check("BUILD JSON is honest about ticked-but-no-change rows",
      "TICKED, BUT NOT WRITTEN" in bm)

# =====================================================================
print("\n== 4. the ask follows the ticks ==")
check("the prompt builder takes an explicit id set",
      "function slotmapContext(overrideIds)" in sd
      and "async function slotmapPromptFor(overrideIds)" in sd)
check("COPY THE ASK passes the modal's own ids",
      "slotmapPromptFor(ids)" in bm and "bmPromptIds()" in bm)
check("copying with nothing ticked is refused with instructions",
      "NOTHING TICKED" in bm)
check("the live coverage note rides the ask row",
      'id="bm-ask-note"' in bm and "the ask covers" in bm)
check("the note repaints on every change (bmUpdateCount paints it)",
      "bm-ask-note" in bm.split("function bmUpdateCount()")[1].split("\n  }")[0])

# =====================================================================
print("\n== 5. the folder list is the whole tree ==")
check("the server walks every ancestor",
      '"/".join(segs[:i])' in read("studio/storage/textures.py"))
check("each entry carries direct + at-or-under counts",
      '"direct": 0, "count": 0' in read("studio/storage/textures.py"))
check("the bindings studio states the rule",
      "Every folder with a texture in it or under it is listed" in tb)
check("the batch dropdown shows at-or-under numbers",
      "at-or-under" in bm)
check("the texture library picker shows at-or-under numbers + hint",
      "at-or-under" in texlib
      and "every folder with a texture in it or under it" in texlib)

# =====================================================================
print("\n== 6. the frozen sheet still covers every utility (the 12.17-2 fence) ==")
tail = (UI / "css/studio.tailwind.css").read_text(encoding="utf-8")
stud = (UI / "css/studio.css").read_text(encoding="utf-8")
both = tail + "\n" + stud


def esc(cls):
    e = (cls.replace("\\", "\\\\").replace(":", r"\:").replace("/", r"\/")
             .replace("[", r"\[").replace("]", r"\]").replace(".", r"\.")
             .replace("!", r"\!"))
    if "[" in cls:
        e = (e.replace("(", r"\(").replace(")", r"\)")
               .replace(",", r"\,").replace("#", r"\#").replace("%", r"\%"))
    return e


def present(cls):
    return (("." + esc(cls)) in both) or (cls in both)


import collections  # noqa: E402
import glob  # noqa: E402
tokens = set()
for f in [UI / "index.html"] + sorted(glob.glob(str(UI / "js/*.js"))):
    txt = Path(f).read_text(encoding="utf-8")
    for m in re.finditer(r'class(?:Name)?\s*=\s*"([^"]+)"', txt):
        tokens.update(m.group(1).split())
    for m in re.finditer(r'"([^"\n]{1,400})"|\'([^\'\n]{1,400})\'', txt):
        s = m.group(1) if m.group(1) is not None else m.group(2)
        if s and " " in s:
            tokens.update(s.split())
    for m in re.finditer(r"`([^`]+)`", txt, re.S):
        body = re.sub(r"\$\{[^{}]*\}", " ", m.group(1))
        for line in body.split("\n"):
            toks = line.split()
            if toks and len(toks) <= 24:
                tokens.update(t for t in toks
                              if re.match(r"^[a-zA-Z0-9:.\[\]/#%(),_-]+$", t))

BANK_ACCENTS = ("sky", "fuchsia", "amber")
DYNAMIC = set()
for a in BANK_ACCENTS:
    for pat in ("bg-{a}-400/10", "bg-{a}-400/15", "hover:bg-{a}-400/30",
                "border-{a}-400/20", "border-{a}-400/30",
                "text-{a}-200", "text-{a}-300/90"):
        DYNAMIC.add(pat.format(a=a))


def clean(t):
    t = t.strip('\'"`}')
    t = re.split('"?>', t)[0]
    if "'" in t:
        t = t[:t.index("'")]
    t = t.strip('\'"}(')
    t = t.rstrip(')\'"')
    return t.rstrip(",")


custom = set(re.findall(r"\.([a-zA-Z][\w-]*)", stud))
NONCLASS = {"material-symbols-outlined", "material-icons", "tactile-btn",
            "end-to-end", "grown", "grow", "grow,", "list-sized",
            "right-click", "right-tab-btn", "right-tab-panel",
            "text-kind", "size-2", "grid-folder-section", "top-level"}
PREFIXES = ('text-', 'bg-', 'border-', 'ring-', 'from-', 'to-', 'via-', 'fill-',
            'stroke-', 'shadow-', 'accent-', 'caret-', 'outline-', 'divide-',
            'placeholder-', 'hover:', 'focus:', 'active:', 'disabled:',
            'group-hover:', 'min-', 'max-', 'sm:', 'md:', 'lg:', 'xl:', '2xl:',
            'w-', 'h-', 'm-', 'p-', 'mt-', 'mb-', 'ml-', 'mr-', 'mx-', 'my-',
            'pt-', 'pb-', 'pl-', 'pr-', 'px-', 'py-', 'gap-', 'space-', 'top-',
            'bottom-', 'left-', 'right-', 'inset-', 'z-', 'flex-', 'grid-',
            'col-', 'row-', 'order-', 'basis-', 'grow', 'shrink', 'rounded-',
            'font-', 'leading-', 'tracking-', 'whitespace-', 'overflow-',
            'object-', 'opacity-', 'transition', 'duration-', 'ease-', 'delay-',
            'animate-', 'scale-', 'rotate-', 'translate-', 'skew-', 'origin-',
            'cursor-', 'select-', 'list-', 'decoration-', 'underline-',
            'backdrop-', 'items-', 'justify-', 'content-', 'self-', 'place-',
            'table-', 'align-', 'pointer-events-', 'resize-', 'scroll-',
            'snap-', 'touch-', 'will-', 'isolate', 'mix-', 'contain-',
            'columns-', 'break-', 'box-', 'clear-', 'float-', 'appearance-',
            'aspect-', 'size-', 'indent-', 'start-', 'end-')
missing = []
for t in tokens:
    c = clean(t)
    if not c or "${" in c or c in custom or c in NONCLASS or c in DYNAMIC:
        continue
    if not any(c.lstrip('!-').startswith(p) for p in PREFIXES):
        continue
    if not present(c):
        missing.append(c)
for c in DYNAMIC:
    if not present(c):
        missing.append("dynamic:" + c)
check("css: every UI utility resolves ({} tokens checked)".format(len(tokens)),
      not missing, str(sorted(set(missing))[:12]))


# =====================================================================
print("\n== 7. live: the whole tree, the explicit-id prompt, the unmapped engine ==")


def call(base, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def live_suite():
    ws = tempfile.mkdtemp(prefix="db_verify_v41_")
    port = 8894
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "studio_server.py"),
                             "--workspace", ws, "--port", str(port)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://localhost:{port}"
    try:
        for _ in range(40):
            try:
                h = call(base, "/api/health")
                break
            except Exception:
                time.sleep(0.25)
        else:
            check("server boots", False, "no answer")
            return
        # (2026.12.17-4) The stamp check no longer pins this round's
        # literal - later rounds bump BUILD_ID, and a pinned check would
        # fail every one of them. The intent is agreement: the server
        # reports exactly the build the source claims.
        src_build = ""
        try:
            api_src = (ROOT / "studio" / "http_api.py").read_text(encoding="utf-8")
            m = re.search(r'BUILD_ID\s*=\s*"([^"]+)"', api_src)
            if m:
                src_build = m.group(1)
        except Exception:
            pass
        check("server boots + the source's own stamp",
              bool(src_build) and h.get("build") == src_build,
              f"health={h.get('build')} source={src_build}")

        def by_name(r, name):
            for pid, p in (r.get("projects") or {}).items():
                if p.get("name") == name:
                    return pid
            return ""

        def make(name, track, folder, dsl):
            r = call(base, "/api/projects", {"name": name, "track": track,
                                             "folder": folder})
            pid = by_name(r, name)
            r = call(base, "/api/compile", {"projectId": pid,
                                            "rawAiResponse": dsl,
                                            "userPrompt": name, "mode": "new_take"})
            cm = (r["projects"][pid]["commits"] or [{}])[-1]
            return pid, cm.get("status")

        # Two textures: one three folders deep, one shallow.
        t1, s1 = make("tex_deep", "texture", "STRATA/Armor/S2/Textures",
                      "```texture \"plate_deep\" size=16\n  fill color=#5a5f66\n"
                      "  rect x=2 y=2 w=3 h=3 color=#8a6d3b\n```")
        t2, s2 = make("tex_shallow", "texture", "STRATA/Textures",
                      "```texture \"plate_shallow\" size=16\n  fill color=#4a4f56\n"
                      "  rect x=2 y=2 w=3 h=3 color=#7a6d3b\n```")
        check("both textures compile", s1 == "PASS" and s2 == "PASS", f"{s1}/{s2}")

        # THE WHOLE TREE: a texture three folders deep lists all three
        # ancestors, each with the right direct/at-or-under counts.
        r = call(base, "/api/textures/usable", {"scope": "", "target": ""})
        scopes = {s["path"]: s for s in (r.get("scopes") or [])}
        check("the root ancestor is listed",
              "STRATA" in scopes, str(sorted(scopes)))
        check("the mid ancestor is listed", "STRATA/Armor" in scopes)
        check("the near ancestor is listed", "STRATA/Armor/S2" in scopes)
        check("the leaf is listed", "STRATA/Armor/S2/Textures" in scopes)
        if "STRATA" in scopes:
            check("root counts both textures at-or-under, none directly",
                  scopes["STRATA"].get("count") == 2 and scopes["STRATA"].get("direct") == 0,
                  str(scopes["STRATA"]))
        if "STRATA/Armor" in scopes:
            check("mid ancestor counts the deep one only",
                  scopes["STRATA/Armor"].get("count") == 1
                  and scopes["STRATA/Armor"].get("direct") == 0,
                  str(scopes["STRATA/Armor"]))
        if "STRATA/Armor/S2/Textures" in scopes:
            check("the leaf counts its texture directly",
                  scopes["STRATA/Armor/S2/Textures"].get("count") == 1
                  and scopes["STRATA/Armor/S2/Textures"].get("direct") == 1,
                  str(scopes["STRATA/Armor/S2/Textures"]))
        if "STRATA/Textures" in scopes:
            check("the shallow folder counts directly",
                  scopes["STRATA/Textures"].get("count") == 1
                  and scopes["STRATA/Textures"].get("direct") == 1,
                  str(scopes["STRATA/Textures"]))
        order = [s["path"] for s in (r.get("scopes") or [])]
        depths = [p.count("/") for p in order]
        check("root-first: ancestors sort above their children",
              depths == sorted(depths), str(list(zip(order, depths))))

        # Three models: two for the prompt check, one wearing an
        # already-agreed colour for the unmapped engine.
        a_id, sa = make("crate_a", "model", "STRATA/Armor",
                        "```model crate_a\n  bone body\n"
                        "    box from=(0,0,0) to=(4,4,4) color=#8B5A2B\n```")
        b_id, sb = make("crate_b", "model", "STRATA/Armor",
                        "```model crate_b\n  bone body\n"
                        "    box from=(0,0,0) to=(4,4,4) color=#292F34\n```")
        c_id, sc_ = make("crate_c", "model", "STRATA/Armor",
                         "```model crate_c\n  bone body\n"
                         "    box from=(0,0,0) to=(4,4,4) color=#8B5A2B\n```")
        check("the three models compile", sa == "PASS" and sb == "PASS" and sc_ == "PASS",
              f"{sa}/{sb}/{sc_}")

        # THE ASK FOLLOWS THE TICKS: the prompt endpoint (what COPY THE
        # ASK now feeds the modal's own ids into) names EXACTLY the ids
        # it is handed - and nothing else.
        r = call(base, "/api/slotmap/prompt",
                 {"projectIds": [a_id], "batch": True, "scope": "",
                  "includeTextures": True, "includeColours": True})
        p1 = r.get("prompt") or ""
        check("explicit ids: the prompt names the asked asset",
              "crate_a" in p1)
        check("explicit ids: the single-asset ask says ONLY this asset",
              "only this asset" in p1, p1[:120])
        check("explicit ids: an unasked sibling is NOT in the prompt",
              "crate_b" not in p1 and "crate_c" not in p1)
        r = call(base, "/api/slotmap/prompt",
                 {"projectIds": [b_id, c_id], "batch": True, "scope": "",
                  "includeTextures": True, "includeColours": True})
        p2 = r.get("prompt") or ""
        check("a different ticked set produces a different ask",
              "crate_b" in p2 and "crate_c" in p2 and "crate_a" not in p2)

        # THE UNMAPPED ENGINE STILL RUNS (the ask's machinery behind the
        # event): crate_a's own binding is the vote; crate_c follows it.
        call(base, "/api/slots/bind", {"projectId": a_id, "hex": "#8B5A2B",
                                       "texture": "tex_shallow"})
        r = call(base, "/api/slotmap/unmapped", {"workspaceId": ""})
        entry = next((x for x in (r.get("assets") or []) if x.get("name") == "crate_c"), None)
        check("unmapped: the flat sibling is reported",
              entry is not None)
        if entry:
            sug = next((u for u in entry.get("unmapped", []) if u.get("hex") == "#8B5A2B"), {})
            check("unmapped: the suggestion is the sibling's established binding",
                  sug.get("suggest") == "tex_shallow", str(sug))
        r = call(base, "/api/slotmap/automap", {"workspaceId": "", "apply": False})
        hit = next((x for x in (r.get("assets") or []) if x.get("name") == "crate_c"), None)
        check("automap dry-run: exactly the suggested bind, previewed",
              hit is not None and hit.get("bound", {}).get("#8B5A2B") == "tex_shallow",
              str(hit))

        # The db:texconfig doors still write (the event's senders).
        r = call(base, "/api/scopes/set", {"scope": "dir:STRATA/Armor",
                                           "key": "slot_bindings",
                                           "value": {"#292F34": "tex_deep"}})
        check("scopes/set still writes the configuration",
              r.get("ok") is True, str(r)[:120])
        r = call(base, "/api/slots", {"projectId": b_id})
        eff = (r.get("effectiveBindings") or {}).get("#292F34")
        check("a folder default still resolves onto the asset",
              eff == "tex_deep", str(eff))

    finally:
        proc.terminate()
        proc.wait(timeout=10)


try:
    urllib.request.urlopen(B + "/api/health", timeout=2)
    HAS_LIVE = True
except Exception:
    HAS_LIVE = False

if not HAS_LIVE:
    print("(no live server on " + B + " - booting a private one for the live section)")
    live_suite()
else:
    print("(live server found on " + B + " - running the live section against it)")
    # A shared live server may carry other fixtures; run the section on a
    # private server anyway so the counts are exact.
    live_suite()

print("\nv41: {} passed, {} failed".format(len(PASS), len(FAIL)))
if FAIL:
    print("FAILED:")
    for f in FAIL:
        print("  - " + f)
    sys.exit(1)
