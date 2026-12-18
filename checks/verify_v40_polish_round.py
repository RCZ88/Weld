#!/usr/bin/env python3
"""verify_v40 — the 2026.12.17-2 polish round.

Covers, static and live:
  1.  THE FROZEN SHEET, COMPLETED - every utility class token the UI's
      markup actually uses resolves in studio.tailwind.css or studio.css
      (the dark-theme invisibility bug was missing rules, and this check
      is the fence: a future round that ships markup the sheet lacks
      fails HERE, not in front of the operator).
  2.  THE VAULT - round trip, tamper detection, 0600 perms, no plaintext
      at rest, the legacy llmApiKey migration scrub.
  3.  THE PROVIDERS DOORS - GET is masked (hasKey + hint, never the key),
      save writes the vault, active switch syncs the legacy relay keys
      and enables the card, test answers honestly when nothing listens.
  4.  THE MCP INFO - tool count, names, client snippets.
  5.  THE PANEL MANAGER + CLEAN UI - module, script tag, header buttons,
      the PANELS popover panel, the poplayer's prefer-direction wiring.
  6.  THE PROVIDERS PANEL - the settings rail entry, the panel container,
      the engine form's key field became the vault door.
  7.  GROUPS ARE CUES - a model event firing a bank GROUP name compiles
      PASS end to end (the 12.16-7 promise, fixed here), and the bank
      merge carries the group def to the model payload.
  8.  THE README - features-first (the studio tour before What's new),
      every referenced image exists, the version log demoted.

Run against a live server:  python3 checks/verify_v40_polish_round.py 8766
"""
import json
import os
import re
import sys
import tempfile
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


def jreq(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data,
                               headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"ok": False, "_status": e.code}


# =====================================================================
print("\n== 1. the frozen sheet, complete ==")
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


import collections
import glob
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
    # JS object tails: text-zinc-600',textContent:'view_in_ar'} -> the class
    # (after the edge strip, any REMAINING quote is code, not a class)
    if "'" in t:
        t = t[:t.index("'")]
    t = t.strip('\'"}(')
    # JS ternary/paren tails: bg-black/30') -> bg-black/30 (arbitrary
    # values always end in ']', so a trailing ')' is never meaningful).
    t = t.rstrip(')\'"')
    return t.rstrip(",")

custom = set(re.findall(r"\.([a-zA-Z][\w-]*)", stud))
NONCLASS = {"material-symbols-outlined", "material-icons", "tactile-btn",
             # English words and JS hooks that merely carry a utility prefix
             "end-to-end", "grown", "grow", "grow,", "list-sized",
             "right-click", "right-tab-btn", "right-tab-panel",
             "text-kind", "size-2", "grid-folder-section", "top-level"}
# The generator's authoritative utility filter: a candidate must carry a
# real Tailwind prefix (text-, bg-, border-, ...) - kebab-case prose and
# JS selector hooks (commit-card, ds-input, ...) are not utilities.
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
check("css: the packer's selected state exists",
      present("bg-violet-400/[0.16]") and present("ring-violet-300/30"))
check("css: the bank accents exist (sky/fuchsia/amber cross-products)",
      present("bg-fuchsia-400/15") and present("hover:bg-amber-400/30"))
check("css: shadow-glow-emerald exists", ".shadow-glow-emerald" in both)

# =====================================================================
print("\n== 2. the vault (local, no server needed) ==")
sys.path.insert(0, str(ROOT))
from studio.vault import Vault  # noqa: E402

tmp = Path(tempfile.mkdtemp())
v = Vault(tmp / ".dbvault.json")
check("vault: opens + creates 0600", v.ok and
      oct(os.stat(tmp / ".dbvault.json").st_mode & 0o777) == "0o600")
v.set("llm:opencode", "sk-roundtrip-AB12CD34")
check("vault: round trip", v.get("llm:opencode") == "sk-roundtrip-AB12CD34")
check("vault: hint masks to first+last4", v.hint("llm:opencode") == "s...CD34")
doc = json.loads((tmp / ".dbvault.json").read_text())
doc["entries"]["llm:opencode"]["c"] = doc["entries"]["llm:opencode"]["c"][:-2] + "AA"
(tmp / ".dbvault.json").write_text(json.dumps(doc))
v2 = Vault(tmp / ".dbvault.json")
check("vault: tampered entry reads as absent", v2.get("llm:opencode") is None)
raw = (tmp / ".dbvault.json").read_text()
check("vault: no plaintext at rest", "sk-roundtrip" not in raw)

# =====================================================================
print("\n== 3. the providers doors (live) ==")
r = jreq("POST", "/api/settings/providers", {})
check("providers: view answers", bool(r.get("ok")), str(r)[:120])
prov = r.get("providers") or {}
check("providers: opencode + ollama + custom, masked",
      set(prov.keys()) >= {"opencode", "ollama", "custom"}
      and all("apiKey" not in json.dumps(p) for p in prov.values()))
check("providers: vault health stated", bool((r.get("vault") or {}).get("ok")))

r = jreq("POST", "/api/settings/providers/save",
         {"provider": "opencode", "endpoint": "http://127.0.0.1:4096/v1/chat/completions",
          "model": "glm-4.6", "apiKey": "sk-v40-secret-9911"})
check("providers: key save answers ok", bool(r.get("ok")), str(r)[:120])
r = jreq("POST", "/api/settings/providers", {})
p = (r.get("providers") or {}).get("opencode") or {}
check("providers: key masked to hint", p.get("hasKey") is True
      and p.get("keyHint") == "s...9911", p)
settings = jreq("GET", "/api/settings").get("settings") or {}
check("providers: key never in the settings table",
      not (settings.get("llmApiKey") or "").strip())

r = jreq("POST", "/api/settings/providers/save", {"active": "opencode"})
check("providers: active switch", bool(r.get("ok")) and r.get("active") == "opencode")
settings = jreq("GET", "/api/settings").get("settings") or {}
check("providers: active syncs the legacy relay keys",
      settings.get("llmProvider") == "opencode"
      and "4096" in (settings.get("llmEndpoint") or "")
      and settings.get("llmModel") == "glm-4.6", {k: settings.get(k) for k in
      ("llmProvider", "llmEndpoint", "llmModel")})
r = jreq("POST", "/api/settings/providers", {})
check("providers: switching active enabled the card",
      (r.get("providers") or {}).get("opencode", {}).get("enabled") is True)

r = jreq("POST", "/api/settings/providers/test", {"provider": "ollama"})
check("providers: test fails honestly when nothing listens",
      r.get("ok") is False and "could not reach" in (r.get("error") or ""), str(r)[:140])

# plaintext written to the legacy field is scrubbed on next vault contact
jreq("PUT", "/api/settings", {"llmApiKey": "sk-legacy-plaintext-4242"})
jreq("POST", "/api/settings/providers", {})
settings = jreq("GET", "/api/settings").get("settings") or {}
check("providers: legacy plaintext migrated + scrubbed",
      not (settings.get("llmApiKey") or "").strip())
r = jreq("POST", "/api/settings/providers", {})
ids = [e.get("id") for e in (r.get("vault") or {}).get("entries") or []]
check("providers: the legacy key landed in the vault",
      any(i.startswith("llm:") for i in ids), ids)

# =====================================================================
print("\n== 4. the MCP info (live) ==")
r = jreq("POST", "/api/mcp/info", {})
tools = r.get("tools") or []
names = {t.get("name") for t in tools}
check("mcp: tool list answers", bool(r.get("ok")) and len(tools) >= 20, len(tools))
check("mcp: the generic door + ledger tools present",
      {"studio_do", "action_history", "undo", "query_assets", "import_texture"} <= names,
      sorted({"studio_do", "action_history", "undo"} - names))
check("mcp: client snippets carry copyable code",
      all(s.get("code") for s in (r.get("snippets") or {}).values()))

# =====================================================================
print("\n== 5. the panel manager + CLEAN UI (static) ==")
pm = (UI / "js/108-panel-mgr.js").read_text(encoding="utf-8")
idx = (UI / "index.html").read_text(encoding="utf-8")
check("panels: 108 module + script tag",
      pm and 'ui/js/108-panel-mgr.js' in idx)
check("panels: drag + clamp + persist",
      "dbMakeDraggable" in pm and "dbPanelStore" in pm and "dbClampToViewport" in pm)
check("panels: the error center is draggable, double-click re-docks",
      "error-center" in pm and "dblclick" in pm)
check("panels: CLEAN UI resets pods + closes the transient surfaces",
      "dbCleanUi" in pm and "setCollapsed" in pm and "closePromptPalette" in pm)
check("panels: header buttons + the PANELS popover panel",
      'clean-ui-btn' in pm and 'panels-pop-btn' in pm
      and 'id="panels-pop"' in idx and 'panels-pop-clean' in idx)
pop = (UI / "js/94-poplayer.js").read_text(encoding="utf-8")
check("panels: the poplayer prefers direction (down from the top bar, up from the dock)",
      "prefer" in pop and "'up'" in pop and "'down'" in pop
      and "popPrefer" in pop)

# =====================================================================
print("\n== 6. the providers panel (static) ==")
sp = (UI / "js/109-settings-providers.js").read_text(encoding="utf-8")
check("providers ui: module + script tag",
      sp and 'ui/js/109-settings-providers.js' in idx)
check("providers ui: the settings rail carries the entry",
      "AI PROVIDERS" in (UI / "js/79-settings-page.js").read_text(encoding="utf-8"))
check("providers ui: the panel container exists",
      'id="settings-providers-panel"' in idx)
check("providers ui: cards, vault status, test, MCP section",
      "provProviderCard" in sp and "provVaultCard" in sp
      and "data-prov-test" in sp and "provMcpSection" in sp)
check("providers ui: the engine form's key field is the vault door now",
      'set-llm-key-manage' in idx and "set-llm-apikey" not in idx)
w = (UI / "js/17-wiring.js").read_text(encoding="utf-8")
save_block = w[w.index("save-settings-btn"):w.index("save-settings-btn") + 1400]
check("providers ui: the relay save no longer writes a plaintext key",
      "llmApiKey:" not in save_block, save_block[:200])

# =====================================================================
print("\n== 7. groups are cues (live, end to end) ==")
fence = "`" * 3
MIX = f"""
{fence}vfxbank v40_fx
  fx plain_spark spark count=20 color=#FFD34D
  group overload
    layer flash color=#FFFFFF size=6 life=0.1 delay=0
    layer bolt color=#1CE8FF segments=6 jitter=2 count=3 life=0.16 delay=0.01
{fence}

{fence}soundbank v40_sfx
  group heavy
    layer thump wave=triangle freq=120 dur=0.2 gain=0.7 delay=0
{fence}

{fence}model v40_ram
  bone body
    box from=(-4,0,-4) to=(4,14,4) color=#5a5f66
  bone arm_r parent=body
    box from=(4,8,-2) to=(7,18,2) color=#3f4652
  socket tip bone=arm_r offset=(0,10,0)
  animation slam
    key arm_r t=0 rot=(0,0,0)
    key arm_r t=0.2 rot=(-70,0,0)
    event hit t=0.2 fx=overload sfx=heavy at=tip
{fence}
"""
r = jreq("POST", "/api/intake", {"mode": "assets", "text": MIX, "dup": "skip"})
rows = r.get("intake") or []
by = {row.get("name"): row.get("status") for row in rows}
check("groups: the batch compiles PASS with a group-fired event",
      by.get("v40_fx") == "PASS" and by.get("v40_sfx") == "PASS"
      and by.get("v40_ram") == "PASS", by)
boot = jreq("GET", "/api/bootstrap")
proj = next((p for p in (boot.get("projects") or {}).values()
             if p.get("name") == "v40_ram"), None)
check("groups: the model asset exists", proj is not None)
mesh = jreq("GET", f"/api/mesh/{proj['id']}/{proj['headCommitId']}") if proj else {}
fx = mesh.get("fx") or {}
check("groups: the group def rides the model payload",
      isinstance(fx.get("overload"), dict)
      and fx["overload"].get("kind") == "group"
      and len(fx["overload"].get("layers") or []) == 2, str(fx.get("overload"))[:120])
check("groups: the group's fx provenance names the bank",
      (mesh.get("fxSources") or {}).get("overload") == "v40_fx")

# =====================================================================
print("\n== 8. the README, features-first ==")
rm = (ROOT / "README.md").read_text(encoding="utf-8")
i_tour = rm.index("## The studio, feature by feature")
i_batch = rm.index("## THE BATCH SYSTEM")
i_json = rm.index("## The JSON system")
i_new = rm.index("## What's new")
check("readme: the studio tour + batch + json come first",
      i_tour < i_batch < i_json < i_new)
imgs = [m for m in re.findall(r'<img src="([^"]+)"', rm) if not m.startswith("http")]
check("readme: every referenced image exists",
      all((ROOT / i).exists() for i in imgs),
      [i for i in imgs if not (ROOT / i).exists()])
check("readme: screenshots are the body ({} referenced)".format(len(imgs)),
      len(imgs) >= 12)
check("readme: the version log is one demoted section pointing at CHANGELOG",
      rm.count("## What's new") == 1 and "CHANGELOG.md" in rm)
check("readme: the batch system, json system and mapping detail have sections",
      all(h in rm for h in ("## THE BATCH SYSTEM", "## The JSON system", "### Mapping detail")))

# =====================================================================
print()
print(f"{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILED:")
    for f in FAIL:
        print("  - " + f)
sys.exit(1 if FAIL else 0)
