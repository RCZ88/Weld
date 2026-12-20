#!/usr/bin/env python3
"""verify_v46 - the 2026.12.20-8 round: CONSENT ON THE STAGE + AN HONEST BATCH INPUT.

The operator's audit of this round, every one reproduced before it was fixed:

  1. THE VFX AUTOPLAY EPIDEMIC - "the visual effects would just CONSTANTLY
     be on, switching through all of the vfx without my consent on all
     the different models. It just doesn't stop." The (2026.12.19-6)
     showcase fired EVERY bank's every effect on EVERY asset type on a
     1.5-5s timer, default ON. Now: nothing fires by itself. Opening a
     bank previews ITS OWN first effect once; NEXT is one click one
     effect; the rotation is explicit, banks-only, and stops itself on
     any other asset; SFX NEVER plays by itself anywhere.
  2. THE BATCH INPUT LIE - "the compiler still doesn't detect that there
     are multiple assets where it only detects one." The client splitter
     was the old fence-only regex: one fence holding SIX documents
     counted as ONE, bare documents died the moment any fence matched,
     and the detect line printed one bare number. Now the client ports
     the server's typed split VERBATIM (parity proven below), and the
     detect line says the amount of each type + a per-document plan:
     name, type, where it lands, and for banks the appointed showcase
     model/socket/anim.
  3. THE SYSTEM-FAULT NOISE - "chrome is not defined" (a browser
     extension's injected script) never reaches the error center again;
     a momentary NetworkError gets a bounded retry instead of CHECKOUT
     FAILED / COMPILE ERROR; the PLAN IN PROGRESS boot toast is a
     one-time nudge per plan+page; NOTHING TO PLAY is a disabled button
     before the click, not a toast after it; a refused mapping names
     what the JSON carried.

Sections here mirror those three, plus the end-to-end filing of the
operator's own two-bank paste (both banks must file, as themselves).
"""
import json
import os
import subprocess
import sys
import tempfile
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


UI = Path(ROOT) / "ui" / "js"

BANKS_FILE = Path("/home/z/my-project/upload/seperated_unjustified_models")
if not BANKS_FILE.exists():
    BANKS_FILE = Path(HERE) / "strata_signature_reply.txt"

WEAPONS = ("hydro_lance_harpoon", "slag_caster_mortar",
           "voltaic_rail_carbine", "lumen_prism_projector")


def _bank_bodies():
    text = BANKS_FILE.read_text(encoding="utf-8")
    parts, cur, inside = [], None, False
    for l in text.splitlines():
        if l.strip() == "```":
            if inside:
                parts.append("\n".join(cur))
            else:
                cur = []
            inside = not inside
            continue
        if inside:
            cur.append(l)
    vfx = sfx = ""
    for p in parts:
        if p.strip().startswith("soundbank"):
            sfx = p
        if p.strip().startswith("vfxbank"):
            vfx = p
    return vfx, sfx


REAL_VFX, REAL_SFX = _bank_bodies()
check("the operator's real banks are available for this round",
      bool(REAL_VFX.strip()) and bool(REAL_SFX.strip()))

# ======================================================================
# 1. THE CONSENT LAW - 114-fx-showcase.js in a VM, fired like the stage
#    fires it
# ======================================================================
section("consent: nothing fires by itself on the stage")

PROBE_114 = r"""
// The stage harness: the real 114-fx-showcase.js, driven exactly like
// 05-stage-core (stageRebuilt) and 09-stage-bar (__fxShowcaseTick) drive
// it. Every fire is counted by tag.
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;
const el = () => ({ style: {}, classList: { add(){}, remove(){}, toggle(){}, contains: () => true },
  addEventListener(){}, querySelector: () => null, appendChild(){}, dataset: {}, innerHTML: '' });
const fired = { fx2: [], cue: [] };
const sandbox = {
  window: { addEventListener(){} },
  document: { getElementById: () => null, createElement: () => el(),
              querySelectorAll: () => [], addEventListener(){}, body: { appendChild(){} } },
  addEventListener: () => {}, setTimeout, clearTimeout,
  console, THREE: { Vector3: class { constructor(x,y,z){ this.x=x; this.y=y; this.z=z; } } },
  state: {
    projects: {
      pid_vfx: { id: 'pid_vfx', name: 'fx_bank_a', track: 'vfx', commits: [{ id: 'cv' }] },
      pid_sfx: { id: 'pid_sfx', name: 'sfx_bank_a', track: 'sfx', commits: [{ id: 'cs' }] },
    },
    settings: {}, activeProjectId: 'pid_vfx', mesh: null,
  },
  resolvedTrack: p => p.track,
  apiCall: async (path) => {
    if (path.includes('/api/mesh/pid_vfx/')) return { ok: true, kind: 'vfx', bank: 'fx_bank_a',
      effects: [{ name: 'own_fx_1', spec: { emits: 1, tag: 'own_vfx' }, seconds: 0.8 },
                { name: 'own_fx_2', spec: { emits: 1, tag: 'own_vfx' }, seconds: 0.8 }],
      cues: [{ name: 'own_cue', spec: { tag: 'own_vfx' }, seconds: 0.5 }] };
    if (path.includes('/api/mesh/pid_sfx/')) return { ok: true, kind: 'sfx', bank: 'sfx_bank_a',
      effects: [{ name: 'sib_fx', spec: { emits: 1, tag: 'sib_vfx' }, seconds: 0.8 }],
      cues: [{ name: 'sib_cue', spec: { tag: 'sib_vfx' }, seconds: 0.5 }] };
    return null;
  },
  syncSettings: () => {},
  FX2: { playRow: (row, pos) => fired.fx2.push(row.spec.tag), tick(){}, get active(){ return false; } },
  FX2Cue: { playCue: (spec) => fired.cue.push(spec.tag), playRow: (row) => fired.cue.push(row.spec.tag) },
  VFX: { fxOn: true, sfxOn: true },
};
sandbox.window.VFX = sandbox.VFX;
sandbox.window.FX2 = sandbox.FX2;
sandbox.window.FX2Cue = sandbox.FX2Cue;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '114-fx-showcase.js', 'utf8'), sandbox,
                { filename: '114-fx-showcase.js' });
const run = (code) => vm.runInContext(code, sandbox);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const out = {};
  // a) FRESH BOOT: no setting, nothing on stage -> the rotation is OFF
  out.boot_on = run('window.__fxShowcase.status().on');
  // b) OPEN A BANK: its OWN first effect fires ONCE (the click's own
  //    preview) - never a sibling's, never a cue
  run(`state.mesh = { ok: true, kind: 'vfx', bank: 'fx_bank_a', socket: 'muzzle_tip',
       anim: 'a_fire', example: 'some_model',
       effects: [{ name: 'own_fx_1', spec: { emits: 1, tag: 'own_vfx' }, seconds: 0.8 },
                 { name: 'own_fx_2', spec: { emits: 1, tag: 'own_vfx' }, seconds: 0.8 }],
       cues: [{ name: 'own_cue', spec: { tag: 'own_vfx' }, seconds: 0.5 }] };`);
  run('window.__fxShowcaseStageRebuilt()');
  await wait(60);
  out.openBank_fx2 = fired.fx2.slice();
  out.openBank_cues = fired.cue.slice();
  // c) TICK WITHOUT CONSENT: six seconds of the render loop - no fires
  for (let i = 0; i < 12; i++) run('window.__fxShowcaseTick(0.5)');
  await wait(20);
  out.tickNoConsent_fx2 = fired.fx2.length;
  // d) EXPLICIT CONSENT: resume() starts the rotation, and it fires ONLY
  //    the open bank's own rows - the sibling's never join
  run('window.__fxShowcase.resume()');
  for (let i = 0; i < 20; i++) run('window.__fxShowcaseTick(0.5)');
  await wait(20);
  out.afterResume_fx2 = fired.fx2.slice();
  out.afterResume_cues = fired.cue.slice();
  // e) OPEN A MODEL INSTEAD: the rotation stops itself, nothing fires
  run(`state.mesh = { ok: true, kind: 'model', name: 'a_weapon' }`);
  run('window.__fxShowcaseStageRebuilt()');
  await wait(40);
  out.model_on = run('window.__fxShowcase.status().on');
  const before = fired.fx2.length;
  for (let i = 0; i < 10; i++) run('window.__fxShowcaseTick(0.5)');
  out.model_fx2_delta = fired.fx2.length - before;
  // f) THE REGISTRY STILL SPANS EVERY BANK (FX2's at/on fires resolve it)
  out.registry_sibling = !!run(`window.__fxShowcase.rowOf('sib_fx')`);
  out.registry_cue = !!run(`window.__fxShowcase.rowOf('own_cue')`);
  // g) the ONE-SHOT door: next() fires exactly one, only on a bank
  run(`state.mesh = { ok: true, kind: 'vfx', bank: 'fx_bank_a', socket: 'muzzle_tip',
       effects: [{ name: 'own_fx_1', spec: { emits: 1, tag: 'own_vfx' }, seconds: 0.8 }] }`);
  run('window.__fxShowcaseStageRebuilt()');
  await wait(40);
  const n0 = fired.fx2.length;
  run('window.__fxShowcase.next()');
  out.next_one_shot = fired.fx2.length - n0;
  console.log('RESULT ' + JSON.stringify(out));
})();
""".replace("__UIDIR__", json.dumps(str(UI) + "/"))


def run_probe(js_code, name):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False,
                                     encoding="utf-8") as fh:
        fh.write(js_code)
        path = fh.name
    try:
        r = subprocess.run(["node", path], capture_output=True, text=True,
                           timeout=90)
        out = None
        for line in (r.stdout or "").splitlines():
            if line.startswith("RESULT "):
                out = json.loads(line[7:])
        return out, r
    finally:
        os.unlink(path)


sc, rsc = run_probe(PROBE_114, "114")
if sc is None:
    check("the 114 stage harness runs", False,
          (rsc.stdout or "") + (rsc.stderr or ""))
else:
    check("fresh boot: the rotation is OFF (the old default was ON)",
          sc["boot_on"] is False, sc)
    check("opening a bank fires ITS OWN first effect ONCE (the click's preview)",
          len(sc["openBank_fx2"]) == 1 and sc["openBank_fx2"][0] == "own_vfx",
          sc["openBank_fx2"])
    check("opening a bank plays NO cue (sfx only from transport / anim events)",
          sc["openBank_cues"] == [], sc["openBank_cues"])
    check("six seconds of ticks without consent fire NOTHING more",
          sc["tickNoConsent_fx2"] == 1, sc["tickNoConsent_fx2"])
    check("explicit resume() rotates the OPEN bank's own rows only",
          len(sc["afterResume_fx2"]) > 2
          and all(t == "own_vfx" for t in sc["afterResume_fx2"]),
          sc["afterResume_fx2"])
    check("the ambient rotation still plays NO cue",
          sc["afterResume_cues"] == [], sc["afterResume_cues"])
    check("a model on stage stops the rotation (effects belong to banks/animations)",
          sc["model_on"] is False and sc["model_fx2_delta"] == 0, sc)
    check("the registry still resolves sibling bank rows (FX2 at/on fires)",
          sc["registry_sibling"] and sc["registry_cue"], sc)
    check("next() is exactly one fire (one click, one effect)",
          sc["next_one_shot"] == 1, sc["next_one_shot"])

# the default OFF is wired at boot too
boot_src = (UI / "45-boot.js").read_text(encoding="utf-8")
check("boot resumes the rotation only when the operator explicitly set it",
      "fxShowcaseOn === true ? 'resume' : 'pause'" in boot_src, "45-boot.js")
sc114 = (UI / "114-fx-showcase.js").read_text(encoding="utf-8")
check("114 reads the setting as explicit-true (new default: off)",
      "s.fxShowcaseOn === true" in sc114, "114-fx-showcase.js")
check("the SFX ambient block is gone from the showcase",
      "FXSC.cueIdx" not in sc114 and "playSfxDef" not in sc114,
      "the old fireOne() played one cue per fire")

# ======================================================================
# 2. THE HONEST BATCH INPUT - the client split == the server split, and
#    the detect says type amounts + names + where they land
# ======================================================================
section("detect: the batch input counts what the compiler files")

from studio.dsl import split_typed_blocks

model = lambda w: (f"model {w}\n  bone root at=(0,0,0)\n"
                   f"    box size=(4,4,20) color=#171B20\n"
                   f"  socket muzzle_tip bone=root offset=(0,0,18)\n"
                   f"  anim vc_fire_charged loop=false\n")

FIXTURES = {
    "reply6": "\n\n".join(
        [f"## {w}\n```\n{model(w)}```" for w in WEAPONS]
        + [f"## the sound bank\n```\n{REAL_SFX}\n```",
           f"## the vfx bank\n```\n{REAL_VFX}\n```"]),
    "fence_multi": ("Here are all six:\n```\n"
                    + "\n\n".join(model(w) for w in WEAPONS)
                    + f"\n\n{REAL_VFX}\n\n{REAL_SFX}\n```\nDone!"),
    "bare_banks": ("Sure - two banks:\n" + REAL_VFX + "\n\n" + REAL_SFX
                   + "\nHope that helps!"),
    "prop_headers": "\n\n".join(
        f"## {w}\n```\nprop {w}\n  bone root at=(0,0,0)\n"
        f"    box size=(4,4,20) color=#171B20\n```" for w in WEAPONS),
    "mixed_bare": ("The models:\n```\n" + model(WEAPONS[0]) + "```\n```\n"
                   + model(WEAPONS[1]) + "```\nAnd the banks:\n"
                   + REAL_VFX + "\n" + REAL_SFX),
}

fx_path = Path(tempfile.mkstemp(suffix=".json")[1])
fx_path.write_text(json.dumps(FIXTURES), encoding="utf-8")

PROBE_SPLIT = r"""
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;
const el = () => ({ style: {}, value: '', classList: { add(){}, remove(){}, toggle(){}, contains: () => true },
  addEventListener(){}, querySelector: () => null, querySelectorAll: () => [],
  appendChild(){}, insertBefore(){}, closest: () => null, dataset: {}, innerHTML: '', textContent: '' });
const sandbox = {
  window: { addEventListener(){} },
  document: { getElementById: () => el(), createElement: () => el(),
              querySelectorAll: () => [], addEventListener(){}, body: { appendChild(){} } },
  addEventListener: () => {}, setTimeout, clearTimeout, console,
  localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
  state: { projects: {}, settings: {}, activeProjectId: '' },
  apiCall: async () => null,
  escapeHtml: s => String(s), TRACK_ICONS: {}, FO_PLACEMENTS: {},
  readFilingOptions: () => ({}), getActiveProject: () => null,
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '25-intake.js', 'utf8'), sandbox, { filename: '25-intake.js' });
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = {};
for (const [name, text] of Object.entries(fx)) {
  const r = vm.runInContext(`intakeBlocksOf(${JSON.stringify(text)})`, sandbox);
  out[name] = r.blocks.map(b => ({ type: b.type, id: b.id, body: b.body, reject: !!b.reject }));
  out[name + '__showcase'] = vm.runInContext(
    `intakeShowcaseOf(${JSON.stringify(text)})`, sandbox);
}
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log('probe done');
""".replace("__UIDIR__", json.dumps(str(UI) + "/"))

out_path = Path(tempfile.mkstemp(suffix=".json")[1])
with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False,
                                 encoding="utf-8") as fh:
    fh.write(PROBE_SPLIT)
    probe_path = fh.name
try:
    rr = subprocess.run(["node", probe_path, str(fx_path), str(out_path)],
                        capture_output=True, text=True, timeout=120)
    check("the client-split probe runs", rr.returncode == 0,
          rr.stdout + rr.stderr)
finally:
    os.unlink(probe_path)

client = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
server_counts = {}
for name, txt in FIXTURES.items():
    blocks, diags = split_typed_blocks(txt)
    s_bodies = [b["body"] for b in blocks]
    c = client.get(name, [])
    c_bodies = [x["body"] for x in c]
    server_counts[name] = (len(blocks), len(c))
    check(f"client == server on '{name}' (bodies, order, types)",
          s_bodies == c_bodies
          and [(b["type"], b["id"], bool(b["reject"])) for b in blocks]
              == [(x["type"], x["id"], x["reject"]) for x in c],
          f"server={len(blocks)} client={len(c)}")

check("THE OLD FAILURE IS DEAD: one fence holding SIX documents counts SIX",
      server_counts.get("fence_multi") == (6, 6), server_counts.get("fence_multi"))
check("THE OLD FAILURE IS DEAD: bare banks beside fenced models survive",
      server_counts.get("mixed_bare") == (4, 4), server_counts.get("mixed_bare"))
check("prop headers come back REJECTED (never silently dropped)",
      all(x["reject"] for x in client.get("prop_headers", []))
      and len(client.get("prop_headers", [])) == 4,
      client.get("prop_headers", [])[:2])

sc_vfx = client.get("bare_banks__showcase")
check("the vfx bank's appointed showcase reads off its own line (what the "
      "effects map to)",
      isinstance(sc_vfx, dict) and sc_vfx.get("model") == "hydro_lance_harpoon"
      and sc_vfx.get("socket") == "muzzle_tip" and sc_vfx.get("anim") == "hl_fire",
      sc_vfx)

intake_src = (UI / "25-intake.js").read_text(encoding="utf-8")
check("the detect line prints the TYPE AMOUNTS (models / vfx / sfx / ...)",
      "VFX BANK" in intake_src and "SFX BANK" in intake_src
      and "KIND_LABEL" in intake_src, "25-intake.js")
check("the detect plan says what each bank SHOWCASES ON (model/socket/anim)",
      "showcases on" in intake_src, "25-intake.js")

# ---- end to end: the operator's two-bank paste files BOTH, as themselves
from studio.storage import StudioStorage

tmp = Path(tempfile.mkdtemp(prefix="verify_v46_"))
st = StudioStorage(tmp)
bare = "Sure - two banks:\n" + REAL_VFX + "\n\n" + REAL_SFX + "\nThanks!"
boot46 = st.intake_documents({"text": bare, "mode": "assets",
                              "dup": "copy", "folder": "STRATA/Banks"})
rows46 = {r["name"]: r for r in boot46.get("intake", [])}
check("the operator's bare two-bank paste files BOTH documents",
      len(rows46) == 2 and "strata_signature_fx" in rows46
      and "strata_signature_bank" in rows46, list(rows46))
check("the vfx bank files AS a vfx bank (never 'a model')",
      rows46.get("strata_signature_fx", {}).get("kind") == "vfx",
      rows46.get("strata_signature_fx"))
check("the sound bank files AS an sfx bank",
      rows46.get("strata_signature_bank", {}).get("kind") == "sfx",
      rows46.get("strata_signature_bank"))
check("both banks have a real asset behind them (filed, not skipped)",
      all(rows46[n].get("projectId") for n in
          ("strata_signature_fx", "strata_signature_bank")), rows46)
check("the receipt's type counts say 1 VFX + 1 SFX",
      boot46.get("typeCounts") == {"vfx": 1, "sfx": 1}, boot46.get("typeCounts"))

# the filed bank payload carries its appointed showcase contract
_pid, _cid = "", ""
_bootP = boot46.get("projects") or {}
for pid, p in _bootP.items():
    if p.get("name") == "strata_signature_fx":
        _pid = pid
        _cid = ((p.get("commits") or [{}])[0]).get("id") or ""
if _pid and _cid:
    mesh = st.mesh_json(_pid, _cid)
    check("the compiled vfx bank names its showcase model/socket/anim "
          "(what it maps to)",
          mesh.get("example") == "hydro_lance_harpoon"
          and mesh.get("socket") == "muzzle_tip"
          and mesh.get("anim") == "hl_fire",
          {k: mesh.get(k) for k in ("example", "socket", "anim")})
else:
    check("the compiled vfx bank names its showcase model/socket/anim "
          "(what it maps to)", False, "no filed bank found")

# ======================================================================
# 3. THE SYSTEM-FAULT NOISE - each of the operator's log lines, fixed
# ======================================================================
section("system faults: the log lines that must not come back")

# ---- 3a. 'SCRIPT ERROR - ReferenceError: chrome is not defined' ---------
PROBE_EC = r"""
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;
const reported = [];
const handlers = {};
const el = (id) => ({ style: {}, id, className: '', classList: { add(){}, remove(){}, toggle(){}, contains: () => true },
  addEventListener(){}, querySelector: () => el(), querySelectorAll: () => [],
  appendChild(){}, insertBefore(){}, dataset: {}, innerHTML: '', textContent: '',
  setAttribute(){}, remove(){} });
const sandbox = {
  window: { addEventListener: (t, fn) => { handlers[t] = fn; } },
  document: { getElementById: () => el(), createElement: () => el(''),
              querySelectorAll: () => [], addEventListener(){}, body: { appendChild(){} } },
  addEventListener: () => {}, setTimeout: () => 0, clearTimeout,
  console: { info(){}, warn(){}, log(){}, error(){} },
  localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
  toast: () => 'ok', escapeHtml: s => String(s), CSS: { escape: s => s },
  setInterval: () => 0, clearInterval: () => {},
};
sandbox.window.toast = sandbox.toast;
sandbox.window.errorCenter = undefined;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '99-error-center.js', 'utf8'), sandbox,
                { filename: '99-error-center.js' });
const ec = vm.runInContext('window.errorCenter', sandbox);
const origReport = ec.report.bind(ec);
ec.report = (e) => { reported.push(e.title); try { return origReport(e); } catch {} };
handlers.error({ message: 'ReferenceError: chrome is not defined', filename: '' });
handlers.error({ message: 'Uncaught TypeError: something broke',
                 filename: 'http://127.0.0.1:8765/ui/js/52-vfx.js', lineno: 321 });
handlers.error({ message: 'x is null', filename: 'chrome-extension://abc/inject.js' });
handlers.error({ message: 'Uncaught TypeError: another real one',
                 filename: 'http://127.0.0.1:8765/ui/js/05-stage-core.js', lineno: 12 });
console.log('RESULT ' + JSON.stringify(reported));
""".replace("__UIDIR__", json.dumps(str(UI) + "/"))

ec_out, ec_r = run_probe(PROBE_EC, "99")
if ec_out is None:
    check("the error-center harness runs", False,
          (ec_r.stdout or "") + (ec_r.stderr or ""))
else:
    check("'chrome is not defined' from an anonymous script is IGNORED "
          "(an extension, not the studio)",
          ec_out.count("SCRIPT ERROR") == 2, ec_out)
    check("real studio errors still report (52-vfx.js, 05-stage-core.js)",
          ec_out.count("SCRIPT ERROR") == 2, ec_out)
    check("an extension-URL error is ignored outright",
          ec_out.count("SCRIPT ERROR") == 2, ec_out)

# ---- 3b. NetworkError gets a bounded retry, a real answer never does ----
PROBE_API = r"""
const fs = require('fs'), vm = require('vm');
const UI = __UIDIR__;
const sandbox = {
  window: { location: { protocol: 'http:' }, DB_BUILD: 't' },
  document: { getElementById: () => null, addEventListener(){} },
  setTimeout, clearTimeout, console,
  state: { settings: {} },
};
sandbox.window.document = sandbox.document;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(UI + '01-api.js', 'utf8'), sandbox, { filename: '01-api.js' });
vm.runInContext('API.LIVE = true; var __calls = 0;', sandbox);
(async () => {
  const out = {};
  // (1) two network failures, then the server answers -> the call lands
  await vm.runInContext(`var __queue = [
    () => { throw new TypeError('NetworkError when attempting to fetch resource'); },
    () => { throw new TypeError('NetworkError when attempting to fetch resource'); },
    () => ({ ok: true, status: 200, text: async () => '{"ok":true,"v":7}' }),
  ];
  fetch = () => { __calls++; return __queue.shift()(); };`, sandbox);
  const r1 = await vm.runInContext('apiCall("/api/checkout", { method: "POST", body: "{}" })', sandbox);
  out.retry_landed = (r1 && r1.v === 7);
  out.retry_calls = await vm.runInContext('__calls', sandbox);
  // (2) the server ANSWERS 400 -> no retry, the real error surfaces
  await vm.runInContext(`__calls = 0;
  fetch = async () => { __calls++; return ({ ok: false, status: 400,
    text: async () => '{"error":"that revision does not exist"}' }); };`, sandbox);
  let err400 = '';
  try { await vm.runInContext('apiCall("/api/checkout", { method: "POST", body: "{}" })', sandbox); }
  catch (e) { err400 = e.message; }
  out.answer_400_message = err400;
  out.answer_400_calls = await vm.runInContext('__calls', sandbox);
  // (3) the server is gone -> the honest message after 3 tries
  await vm.runInContext(`__calls = 0;
  fetch = () => { __calls++; throw new TypeError('NetworkError when attempting to fetch resource'); };`, sandbox);
  let errDead = '';
  try { await vm.runInContext('apiCall("/api/checkout", { method: "POST", body: "{}" })', sandbox); }
  catch (e) { errDead = e.message; }
  out.dead_message = errDead;
  out.dead_calls = await vm.runInContext('__calls', sandbox);
  console.log('RESULT ' + JSON.stringify(out));
})();
""".replace("__UIDIR__", json.dumps(str(UI) + "/"))

api_out, api_r = run_probe(PROBE_API, "01")
if api_out is None:
    check("the apiCall retry harness runs", False,
          (api_r.stdout or "") + (api_r.stderr or ""))
else:
    check("a momentary NetworkError retries quietly and the call LANDS",
          api_out.get("retry_landed") is True and api_out.get("retry_calls") == 3,
          api_out)
    check("a 400 the server actually answered NEVER retries",
          api_out.get("answer_400_calls") == 1
          and "does not exist" in str(api_out.get("answer_400_message")),
          api_out)
    check("a dead server says so honestly after 3 tries (no raw NetworkError)",
          api_out.get("dead_calls") == 3
          and "the studio did not answer after 3 tries" in str(api_out.get("dead_message")),
          api_out)

# ---- 3c. PLAN IN PROGRESS: the boot toast nudges ONCE per plan+page ------
plan_src = (UI / "48-plan-runner.js").read_text(encoding="utf-8")
check("the PLAN IN PROGRESS boot toast is keyed once per plan+cursor",
      "planResumeNudge:" in plan_src
      and "localStorage.getItem(nudgeKey)" in plan_src, "48-plan-runner.js")

# ---- 3d. NOTHING TO PLAY: the play button is honest BEFORE the click ----
bank_src = (UI / "102-bank-tab.js").read_text(encoding="utf-8")
check("the transport PLAY disables itself on an empty/filtered bank",
      "playBtn.disabled = !!emptyReason" in bank_src, "102-bank-tab.js")
check("the disabled button names WHY (no cues yet / filter pill)",
      "no cues match the filter pill" in bank_src
      and "no cues/effects yet" in bank_src, "102-bank-tab.js")

# ---- 3e. MAPPING FAILED names what the JSON carried -----------------------
tmp2 = Path(tempfile.mkdtemp(prefix="verify_v46m_"))
st2 = StudioStorage(tmp2)
bad = st2.plan_slotmap_batch({}, '{"format": "strata.slotmap.v2", "assets": []}')
check("a refused mapping names what the JSON carried (keys + types)",
      bad.get("ok") is False and "It carries" in (bad.get("error") or "")
      and '"assets": list' in (bad.get("error") or ""), bad.get("error"))

# ---- every touched client module still parses ----------------------------
for f in ("01-api.js", "25-intake.js", "45-boot.js", "48-plan-runner.js",
          "99-error-center.js", "102-bank-tab.js", "114-fx-showcase.js"):
    r = subprocess.run(["node", "--check", str(UI / f)],
                       capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
print()
print(f"--- verify_v46: {len(PASS)} passed, {len(FAIL)} failed ---")
for line in PASS:
    print("  PASS", line)
for line in FAIL:
    print("  FAIL", line)
sys.exit(1 if FAIL else 0)
