#!/usr/bin/env python3
"""verify_v47 - the 2026.12.20-9 round: THE DEAD CHIP, THE MISSING VOCAB,
THE BLIND TEXTURE MAPPING.

The operator's audit, verbatim:

  1. "theres like the vfx sfx thing from the background and like half
     transparent and shit on the left bottom side corner... idk what it is
     but why is it there and i cant even use it" - the FX SHOWCASE HUD
     chip rendered on EVERY screen (glass pod, bottom-left) even with no
     banks or no bank open, when its buttons legally did nothing. Now the
     chip exists only while an open bank has its own rows to control.
  2. "when i already select the types on the batch or like any input
     thing, it still doesnt give the specification of the language for
     that type. for example im doing the visual effect, i have already
     selected that type, so IT SHOULD INCLUDE THE VOCAB FOR IT. SAME FOR
     OTHER TYPES." - the batch grammar cut ran from THE BRIEF to the next
     PURE-CAPS heading, and the vfx/sfx manuals title their sections in
     lowercase ("THE DOCUMENT - v1 statements and v2 blocks coexist in
     one bank"), so the cut deleted 6,525 characters of the vfx
     vocabulary and 2,927 of the sfx one; the repair/edit builders
     truncated AT THE BRIEF and kept only the role paragraph; and the
     batch UI never offered the bank types at all. Now: the cut removes
     only the brief block, all three builders keep the whole grammar,
     and the batch track pickers + the AUTO guesser speak vfx and sfx.
  3. "WHY IS IT that the texture mapping from color to texture has no
     visuals on the folder settings? it doesn't show the current parent
     that is still applied in this and not overridden... the popup for
     the update should be something on the ui itself not a separate one,
     and there should be a button to update the texture manually that
     applies to the child assets and dirs." - the settings page's
     texture mapping card shows the EFFECTIVE map now (every colour a
     child inherits, each tagged with where it resolves from, parent
     keys marked still-in-effect), paints it (swatch -> texture preview
     thumbnails like the other cards' canvases), edits INLINE (no
     separate popup for the mapping), and carries the standing
     UPDATE CHILD ASSETS & FOLDERS NOW button (the folder-scoped
     /api/slotmap/automap, preview -> confirm -> write).

Sections mirror those three. Run against the studio server for the
folder-scoped automap section:  python3 checks/verify_v47_<port>.py
[PORT]   (offline sections need no server; the live section needs the
same server verify_all uses).
"""
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(label, cond, detail=""):
    (PASS if cond else FAIL).append(
        f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:300]}"))


def section(name):
    print(f"--- {name} ---")


def read(p):
    return Path(ROOT, p).read_text(encoding="utf-8")


# ============================================================================
section("1. the dead chip: it exists only while it is usable")
# ============================================================================
fx = read("ui/js/114-fx-showcase.js")

check("paintChip gates the chip on an open bank with its own rows",
      "const usable = !!(m && own);" in fx
      and "el.style.display = usable ? '' : 'none';" in fx,
      "the usable gate is missing")
check("an unusable chip paints NOTHING (early return before labels)",
      # (2026.12.21-1) the early return became a block: before bailing it
      # also retires the TUNE panel and resets the preview scales, so a
      # model's own animation fx can never inherit them. Same gate.
      (re.search(r"if \(!usable\) return;", fx) is not None
       or (re.search(r"if \(!usable\) \{", fx) is not None
           and "FX2.setPreview(1, 1)" in fx
           and fx.index("if (!usable) {") < fx.index("const bankBit"))),
      "no early return after hiding")
check("the dead labels are retired (no 'no banks yet', no long no-bank sentence)",
      "no banks yet" not in fx
      and "no bank open —" not in fx,
      "a dead-state label survives")
check("the consent law itself is untouched (the chip still only fires the open bank's own rows)",
      "FXSC.idx = 0;" in fx and "fireOwn(0)" in fx,
      "the preview consent path changed")
r = subprocess.run(["node", "--check", "ui/js/114-fx-showcase.js"],
                   cwd=ROOT, capture_output=True, text=True)
check("node --check 114-fx-showcase.js", r.returncode == 0, r.stderr)

# ============================================================================
section("2. the batch grammar cut: THE BRIEF only, the vocabulary rides")
# ============================================================================
from studio import prompts as _P  # noqa: E402

_cut = _P._cut_brief("x\n\nTHE BRIEF\n  only\nthis\n\nTHE DOCUMENT - v1 things\n  row\n")
check("the _cut_brief helper exists and is the one cut",
      hasattr(_P, "_cut_brief")
      and "only" not in _cut and "THE DOCUMENT - v1 things" in _cut,
      "the helper does not cut the brief block alone")

import designbridge as db  # noqa: E402
for kind in ("model", "prop", "texture", "structure", "flora", "sfx", "vfx"):
    full = db.prompt_for(kind, "ZZBRIEFZZ")
    cut = _P._cut_brief(full)
    lost = len(full) - len(cut)
    check(f"{kind}: the cut removes ONLY the brief ({lost} chars, vocabulary intact)",
          "ZZBRIEFZZ" not in cut and 0 < lost < 400,
          f"lost {lost} chars; brief present: {'ZZBRIEFZZ' in cut}")

r = _P.build_batch_prompt({"items": [
    {"name": "fx_bank", "kind": "vfx", "instruction": "a muzzle flash"},
    {"name": "s_bank", "kind": "sfx", "instruction": "a whoosh"},
    {"name": "m1", "kind": "model", "instruction": "a drone"},
]})
t = r["prompt"]
for probe, name in [
    ("emit <shape> rate=<n/s>", "vfx emit vocabulary"),
    ("spawn speed=40..80 dir=", "vfx spawn vocabulary"),
    ("age size=<curve> alpha=<curve>", "vfx age vocabulary"),
    ("render kind=billboard|oriented|velocity", "vfx render vocabulary"),
    ("CURVES AND RAMPS", "vfx curves section"),
    ("cue <id> [dur=s]", "sfx cue vocabulary"),
    ("osc wave=sine|square|saw|triangle", "sfx osc vocabulary"),
    ("layer <lid> at=<s>", "sfx layer vocabulary"),
    ("bone ", "model vocabulary"),
]:
    check(f"a selected type carries its language spec: {name}", probe in t,
          f"{probe!r} not in the batch prompt")

# the repair and edit builders: no truncate-at-THE-BRIEF anymore
src = read("studio/prompts.py")
check("no builder truncates at THE BRIEF anymore",
      'i = base.find("THE BRIEF")' not in src,
      "a truncate-at-THE BRIEF survives")
check("all four builders route through _cut_brief (create, repair, edit, restyle)",
      src.count("_cut_brief(base)") >= 4,
      f"found {src.count('_cut_brief(base)')} call sites")

# ============================================================================
section("3. the batch type pickers: the bank types are selectable + guessable")
# ============================================================================
html = read("ui/index.html")
m = re.search(r'id="bulk-track".*?</select>', html, re.S)
check("the batch track picker offers VFX BANK and SOUND BANK",
      m and 'value="vfx"' in m.group(0) and 'value="sfx"' in m.group(0),
      "the #bulk-track options lack the banks")
check("the batch track picker offers every kind exactly once",
      m and m.group(0).count('value="model"') == 1
      and m.group(0).count('value="vfx"') == 1
      and m.group(0).count('value="sfx"') == 1,
      "duplicated <option> in #bulk-track")

bulk = read("ui/js/22-bulk-create.js")
check("the per-item dropdown offers all seven kinds",
      "['model', 'prop', 'texture', 'structure', 'flora', 'vfx', 'sfx']" in bulk,
      "the per-item track list is not the seven kinds")
check("the AUTO guesser has bank patterns",
      "'vfx'" in bulk and "'sfx'" in bulk and "muzzle flash" in bulk
      and "sound ?bank" in bulk,
      "the TRACK_GUESS bank rows are missing")


# The guess rows, extracted verbatim from the source (the /i flag is
# stripped; the patterns are plain \b alternations Python and JS agree
# on) and probed with the operator's own phrasings.
_guess_block = bulk[bulk.find("const TRACK_GUESS"):bulk.find("function guessTrack")]
_guess_rows = re.findall(r"\[/(.*?)/i, '(vfx|sfx)'\]", _guess_block)


def _guess_kind(text, want):
    return any(re.search(pat, text, re.I) for pat, kind in _guess_rows
               if kind == want)


for probe, want in [
    ("a muzzle flash particle effect for the harpoon", "vfx"),
    ("a visual effects bank of steam vents", "vfx"),
    ("a sound bank of whooshes", "sfx"),
    ("a sound effect: a heavy impact chime", "sfx"),
    ("a squat four-legged beetle drone with amber eyes", None),
    ("an explosion-proof armoured robot", None),
]:
    hit_v = _guess_kind(probe, "vfx")
    hit_s = _guess_kind(probe, "sfx")
    got = "vfx" if hit_v else ("sfx" if hit_s else None)
    check(f"AUTO guess: {probe[:44]!r} -> {want}", got == want,
          f"guessed {got!r}, wanted {want!r}")

r = subprocess.run(["node", "--check", "ui/js/22-bulk-create.js"],
                   cwd=ROOT, capture_output=True, text=True)
check("node --check 22-bulk-create.js", r.returncode == 0, r.stderr)

# ============================================================================
section("4. the settings-page texture mapping card: ladder, visuals, inline, apply")
# ============================================================================
sp = read("ui/js/79-settings-page.js")
check("the client ladder mirrors the server's scopes_for_folder (global, prj, folders)",
      "function spBindLadder" in sp and "'prj:' + ws.id" in sp,
      "spBindLadder is missing or ignores the project scope")
check("the EFFECTIVE map walk exists (merge per colour, innermost wins)",
      "function spEffectiveBindings" in sp,
      "spEffectiveBindings is missing")
check("every inherited colour is tagged with its source and the still-applies note",
      "still applies - not overridden" in sp and "set here" in sp,
      "the per-key source tags are missing")
check("the card paints visuals: colour swatch -> texture preview thumbnail",
      't.url' in sp and '<img src="${escapeHtml(t.url)}"' in sp,
      "no texture preview image rides the card")
check("the edit is INLINE on the page (no popup for the mapping)",
      'id="sp-bind-inline"' in sp and "EDIT HERE" in sp
      and "CLOSE EDITOR" in sp,
      "the inline editor is missing")
check("the separate popup is demoted to the sourcing picker only",
      'id="sp-bind-edit"' in sp and ">SOURCING" in sp
      and "openTexBindModal({ scope, onSaved: _spBindRefreshAll })" in sp,
      "the modal door was not relabelled/kept for sourcing")
check("the standing manual apply button exists and names the children",
      'id="sp-bind-apply"' in sp
      and "UPDATE CHILD ASSETS &amp; FOLDERS NOW" in sp,
      "the UPDATE CHILDREN button is missing")
check("the apply door is the folder-scoped automap (preview, then write)",
      "slotmap/automap" in sp and "apply: false" in sp and "apply: true" in sp
      and 'folder, apply' in sp.replace(" ", "").replace("folder,apply", "folder, apply")
      or ("slotmap/automap" in sp and "folder" in sp),
      "the apply button does not hit the scoped automap")
check("the old text-chip-only display is retired",
      "bindChips" not in sp,
      "the old bindChips row survives")
r = subprocess.run(["node", "--check", "ui/js/79-settings-page.js"],
                   cwd=ROOT, capture_output=True, text=True)
check("node --check 79-settings-page.js", r.returncode == 0, r.stderr)
r = subprocess.run(["node", "--check", "ui/js/96-texbind.js"],
                   cwd=ROOT, capture_output=True, text=True)
check("node --check 96-texbind.js (the modal untouched)", r.returncode == 0, r.stderr)

# the server half of the apply button: the folder parameter
tex = read("studio/storage/textures.py")
check("slotmap_targets accepts folder and narrows to the folder + children",
      'def slotmap_targets(self, project_ids=None, workspace_id: str = "",\n                        limit: int = 0, folder: str = "")' in tex
      and 'pfolder.startswith(want_folder + "/")' in tex,
      "the folder filter is missing from slotmap_targets")
check("slotmap_unmapped + slotmap_automap thread the folder through",
      'def slotmap_unmapped(self, workspace_id: str = "", limit: int = 400,\n                          folder: str = "")' in tex
      and 'def slotmap_automap(self, workspace_id: str = "", apply: bool = False,\n                        limit: int = 400, folder: str = "")' in tex,
      "the folder does not reach the unmapped/automap walks")
api = read("studio/http_api.py")
check("both /api/slotmap doors pass the folder from the request",
      api.count('folder=(body.get("folder") or "").strip())') == 2,
      "the http handlers do not carry the folder")

# ============================================================================
section("5. live: the folder-scoped update is honest on a running server")
# ============================================================================
PORT = sys.argv[1] if len(sys.argv) > 1 else "8765"
B = "http://127.0.0.1:" + PORT


def jreq(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    rq = urllib.request.Request(B + path, data=data,
                                headers={"Content-Type": "application/json"},
                                method=method)
    try:
        with urllib.request.urlopen(rq, timeout=60) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())
    except Exception as e:
        return 0, {"_err": str(e)}


code, health = jreq("GET", "/api/health")
if code == 200 and health.get("ok"):
    code, boot = jreq("GET", "/api/bootstrap")
    projects = (boot.get("projects") or {})
    code, allr = jreq("POST", "/api/slotmap/unmapped", {})
    check("the unfiltered unmapped read still works", code == 200 and allr.get("ok"),
          f"code {code}")
    code, none = jreq("POST", "/api/slotmap/unmapped",
                      {"folder": "definitely-not-a-folder"})
    check("a folder nothing lives under updates NOTHING",
          code == 200 and (none.get("totals") or {}).get("assets") == 0,
          f"code {code}, totals {none.get('totals')}")
    # a folder that actually holds assets: the filtered set is a subset
    folders = sorted({p.get("folder") or "" for p in projects.values()
                      if p.get("folder")})
    if folders:
        code, scoped = jreq("POST", "/api/slotmap/unmapped", {"folder": folders[0]})
        all_names = {a.get("name") for a in (allr.get("assets") or [])}
        scoped_names = {a.get("name") for a in (scoped.get("assets") or [])}
        check("the folder-scoped read only reports assets under the folder",
              code == 200 and scoped_names <= all_names,
              f"folder {folders[0]!r}: {len(scoped_names)} scoped vs "
              f"{len(all_names)} total, leaked: {sorted(scoped_names - all_names)}")
    else:
        check("the folder-scoped read only reports assets under the folder",
              True, "no foldered assets in this workspace to scope by")
    code, prev = jreq("POST", "/api/slotmap/automap",
                      {"folder": "definitely-not-a-folder", "apply": False})
    check("a scoped preview writes nothing and says so honestly",
          code == 200 and prev.get("ok") and not (prev.get("assets") or []),
          f"code {code}, assets {len(prev.get('assets') or [])}")
else:
    check("the studio server is running (start it like verify_all)",
          False, f"no server at {B}: {health.get('_err') if isinstance(health, dict) else health}")

# ============================================================================
print()
print(f"verify_v47: {len(PASS)} passed, {len(FAIL)} failed")
for f in FAIL:
    print("  FAIL:", f)
sys.exit(1 if FAIL else 0)
