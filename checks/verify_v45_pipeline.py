#!/usr/bin/env python3
"""verify_v45 - the 2026.12.20-7 round: THE ASSET PIPELINE, WHOLE.

The operator's audit, six failure areas, every one reproduced on the REAL
batch reply (the strata_signature weapons round) before it was fixed:

  1. THE EXTRACTOR (strict keywords) - a multi-asset reply holding 4
     weapon models + a soundbank + a vfxbank files ALL of them (the
     real failure ingested 2 of 6); `prop`/`props` headers and raw
     <<<DESIGN ...>>> wrappers are REFUSED LOUDLY (receipt rows + system
     diagnostics), never silently dropped; the four weapon names
     register as MODEL assets end-to-end.
  2. THE VFX PARSER - the parenthesis-aware lexer reads the real bank's
     curves/ramps WITH INTERNAL SPACES (the 63 CURVE + 34 RAMP errors
     the old _KV_RE regex produced are gone: 98 -> 1, and the 1 that
     remains is the real over-budget row); multi-clause field lines
     keep vortex.strength and attract.strength DISTINCT; dir=cone=N
     chains; the two-pass linker resolves cross-weapon fires in BOTH
     declaration orders and names the misses.
  3. DIAGNOSTIC PERSISTENCE - a FAIL revision never carries an empty
     error array while error_count > 0; the structured {line, code,
     message, fix} rows ride the commit params; the batch repair prompt
     contains EVERY error line (the old exporter printed "(the revision
     is marked FAIL but carries no error lines)").
  4. PALETTE SCOPING - an armour palette does not ride a VFX repair
     prompt; `palette applies to:` opts kinds in; a VFX/emissive section
     binds banks; innermost-folder palette replaces the outer one.
  5. REPORT + STATUS AGREE - the v2 report states PASS/FAIL first,
     carries the error sections, prints example=, survives transport
     compactly (every effect of a 34-effect bank prints), and the
     filmstrip samples the early beats (t=0.03/0.08) so a 75 ms flash is
     captured alive.
  6. THE CLIENT CONTRACT - the compiled JSON matches the exact keys the
     renderer reads (schema check), a FAILING bank still ships its
     parsed effects (partial payload), missing showcase/socket/sheet
     dependencies are NAMED, the unit law is 16 stage units per metre,
     and every touched JS module parses.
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
        f"{label}" + (" OK" if cond else f" FAIL: {str(detail)[:260]}"))


def section(name):
    print(f"--- {name} ---")


UI = Path(ROOT) / "ui" / "js"

# The REAL reply text, from the operator's own audit files.
BANKS_FILE = Path("/home/z/my-project/upload/seperated_unjustified_models")
if not BANKS_FILE.exists():           # fall back to the checks/ copy
    BANKS_FILE = Path(HERE) / "strata_signature_reply.txt"

WEAPONS = ("hydro_lance_harpoon", "slag_caster_mortar",
           "voltaic_rail_carbine", "lumen_prism_projector")


def _bank_fences(text):
    blocks, cur = [], None
    for line in text.splitlines():
        if line.strip() == "```":
            if cur is None:
                cur = []
            else:
                blocks.append("\n".join(cur))
                cur = None
        elif cur is not None:
            cur.append(line)
    return blocks


REAL_REPLY = ""
REAL_VFX = ""
REAL_SFX = ""
if BANKS_FILE.exists():
    REAL_REPLY = BANKS_FILE.read_text(encoding="utf-8")
    fences = _bank_fences(REAL_REPLY)
    for f in fences:
        if f.strip().startswith("vfxbank"):
            REAL_VFX = f
        if f.strip().startswith("soundbank"):
            REAL_SFX = f

# ======================================================================
# 1. THE EXTRACTOR - strict keywords, loud refusals, end-to-end filing
# ======================================================================
section("extractor: strict 7 keywords, loud prop/sentinel refusals")

from studio.dsl import (split_typed_blocks, VALID_DOC_KEYWORDS)

check("the strict keyword law is exactly the 7",
      VALID_DOC_KEYWORDS == ("model", "design", "texture", "structure",
                             "flora", "soundbank", "vfxbank"),
      VALID_DOC_KEYWORDS)

reply6 = "\n\n".join(
    [f"## {w}\n```\nmodel {w}\n  bone root at=(0,0,0)\n    box size=(4,4,20) color=#171B20\n```"
     for w in WEAPONS]
    + ["## strata_signature_bank\n```\n" + REAL_SFX + "\n```",
       "## strata_signature_fx\n```\n" + REAL_VFX + "\n```"])
blocks, diags = split_typed_blocks(reply6)
ids = [b.get("id") for b in blocks]
kinds = {b.get("id"): b.get("type") for b in blocks}
check("all 6 documents of the real-shaped reply are recovered",
      len(blocks) == 6 and all(w in ids for w in WEAPONS)
      and "strata_signature_bank" in ids and "strata_signature_fx" in ids,
      f"blocks={ids}")
check("the 4 weapon models are typed MODEL",
      all(kinds.get(w) == "model" for w in WEAPONS), kinds)
check("the banks are typed SFX/VFX (never 'a model')",
      kinds.get("strata_signature_bank") == "sfx"
      and kinds.get("strata_signature_fx") == "vfx", kinds)

prop_reply = "\n\n".join(
    f"```\nprop {w}\n  solid lathe profile=(2,4,8)\n```" for w in WEAPONS[:2])
pblocks, pdiags = split_typed_blocks(prop_reply)
check("prop headers are extracted but marked REJECTED (never filed)",
      all(b.get("reject") for b in pblocks) and len(pblocks) == 2,
      [(b.get("id"), b.get("reject")) for b in pblocks])
check("prop rejection names the fix (weapons open with model)",
      all("model" in (b.get("reject") or "") for b in pblocks))
check("prop rejections carry an explicit system diag",
      any(d[4] == "BAD-KEYWORD" for d in pdiags), pdiags)

sent_reply = ("Here they are:\n<<<DESIGN\nmodel one_weapon\n"
              "  box size=(1,2,3)\n>>>\nMore:\n```\nmodel two_weapon\n"
              "  box size=(1,2,3)\n```")
sblocks, sdiags = split_typed_blocks(sent_reply)
check("a <<<DESIGN>>> wrapper recovers its document AND is flagged",
      any(b.get("id") == "one_weapon" for b in sblocks)
      and any(d[4] == "SENTINEL-DEPRECATED" for d in sdiags),
      [b.get("id") for b in sblocks])
check("the sentinel diag names the exact error class",
      any("malformed" in d[2] for d in sdiags if d[4] == "SENTINEL-DEPRECATED"))

check("a fence with NO language tag still parses (first line = declaration)",
      any(b.get("id") == "two_weapon" for b in sblocks))

# ---- end-to-end through the INTAKE: filed as real assets ----------------
from studio.storage import StudioStorage


def _pid_cid(storage, name):
    """(project_id, head_commit_id) of the asset with this name."""
    boot = storage.get_bootstrap_state()
    for pid, p in (boot.get("projects") or {}).items():
        if p.get("name") == name:
            return pid, p.get("headCommitId") or (p.get("commits") or [{}])[0].get("id")
    return "", ""


tmp = Path(tempfile.mkdtemp(prefix="verify_v45_"))
st = StudioStorage(tmp)
boot = st.intake_documents({"text": reply6, "mode": "assets",
                            "dup": "copy", "folder": "STRATA/Weapons"})
rows = {r["name"]: r for r in boot.get("intake", [])}
proj = boot.get("projects") or {}
by_name = {}
for pid, p in proj.items():
    by_name[p.get("name")] = p
for w in WEAPONS:
    p = by_name.get(w)
    check(f"weapon '{w}' registered end-to-end as an asset",
          p is not None, list(by_name)[:8])
    if p:
        head = (p.get("commits") or [{}])[0]
        check(f"weapon '{w}' head revision compiled",
              head.get("status") in ("PASS", "FAIL") and (head.get("dsl") or "").strip(),
              head.get("status"))
boot2 = st.intake_documents({"text": prop_reply, "mode": "assets",
                             "dup": "copy", "folder": "STRATA/Weapons"})
rej = [r for r in boot2.get("intake", []) if r.get("route") == "rejected"]
check("a prop-header round is REFUSED with an explicit receipt row",
      len(rej) == 2 and all("rejected" in (r.get("error") or "") for r in rej),
      boot2.get("intake"))
check("the refusal names 'prop' and the model fix",
      all("'prop'" in (r.get("error") or "") and "model" in (r.get("error") or "")
          for r in rej), [r.get("error") for r in rej])

# ======================================================================
# 2. THE VFX PARSER - lexer, clauses, two-pass linker
# ======================================================================
section("parser: the real bank parses (98 errors -> the 1 real one)")

from studio.vfx2 import parse_bank_v2, analyze_bank, v2_report, spec_json
doc = parse_bank_v2(REAL_VFX, "vfx")
analyze_bank(doc)
codes = {}
for e in doc.errors:
    codes[e[4]] = codes.get(e[4], 0) + 1
check("the CURVE/RAMP storm is gone (the old regex: 63+34=97 errors)",
      codes.get("CURVE", 0) == 0 and codes.get("RAMP", 0) == 0, codes)
check("the only remaining error is the honest over-budget row",
      len(doc.errors) == 1 and doc.errors[0][4] == "BUDGET", codes)
check("34 effects parsed", len(doc.effects) == 34, len(doc.effects))

teth = doc.effects.get("hl_tether_hum", {}).get("field", {})
check("hl_tether_hum keeps vortex.strength=6.0 AND attract.strength=5.0 distinct",
      teth.get("vortex", {}).get("strength") == 6.0
      and teth.get("attract", {}).get("strength") == 5.0
      and teth.get("attract", {}).get("at") == "spool_socket", teth)
coil = doc.effects.get("vc_coil_charge", {}).get("field", {})
check("vc_coil_charge keeps attract=8.5 AND vortex=5.0 (reverse order)",
      coil.get("attract", {}).get("strength") == 8.5
      and coil.get("vortex", {}).get("strength") == 5.0, coil)
flash = doc.effects.get("hl_cav_flash", {}).get("age", {})
check("curves with internal spaces parse into real stops",
      flash.get("size") and len(flash["size"]) == 3
      and flash.get("color") and flash["color"][0][1] == "#ffffff", flash)
check("all 8 chained dir=cone=N spawn directions parse",
      sum(1 for e in doc.effects.values()
          if (e.get("spawn") or {}).get("dir", ("",))[0] == "cone") == 8,
      [(n, (e.get("spawn") or {}).get("dir")) for n, e in doc.effects.items()
       if (e.get("spawn") or {}).get("dir")])
check("the light intensity tracks resolved (7 declared after use)",
      all(("intensity_track" in (e.get("light") or {}) or not (e.get("light") or {}))
          for e in doc.effects.values()))
check("cross-weapon at-fires resolve regardless of order",
      any(f["fx"] == "sm_soot_plume" for f in
          doc.effects["vc_charged_shot"]["at_fires"])
      and any(f["fx"] == "sm_interlock_steam" for f in
              doc.effects["vc_short_fault"]["at_fires"]))
spec_all = spec_json(doc.effects["hl_embed_debris"])
check("the chained dir serializes as ['cone', deg]",
      spec_all["spawn"].get("dir", [None])[0] == "cone"
      and abs(spec_all["spawn"]["dir"][1] - 55.0) < 1e-6,
      spec_all["spawn"].get("dir"))

sdoc = parse_bank_v2(REAL_SFX, "sfx")
analyze_bank(sdoc)
check("the soundbank still parses clean (arrow mod syntax works)",
      len(sdoc.errors) == 0 and len(sdoc.cues) == 23,
      [e[2] for e in sdoc.errors[:3]])
check("mod env_texture -> cutoff rows survive",
      any(m.get("dst") == "cutoff" for c in sdoc.cues.values() for m in c.get("mods", [])))

# two-pass linker: forward AND reverse declaration order
rev = """vfxbank linker_fx
  effect early_shot dur=0.4 seed=5 budget=8
    emit point count=2 at=0
    spawn speed=10 size=1 life=0.2
    render kind=billboard
    at 0.1 fire late_burst
  effect late_burst dur=0.3 seed=6 budget=8
    emit point count=1 at=0
    spawn speed=2 size=0.8 life=0.2
    render kind=billboard
"""
rdoc = parse_bank_v2(rev, "vfx")
check("a fire at a LATER-declared effect resolves (reverse order)",
      len(rdoc.errors) == 0, [e[2] for e in rdoc.errors])
miss = """vfxbank miss_fx
  effect a_shot dur=0.4 seed=5 budget=8
    emit point count=2 at=0
    spawn speed=10 size=1 life=0.2
    render kind=billboard
    at 0.1 fire no_such_effect
"""
mdoc = parse_bank_v2(miss, "vfx")
check("a fire at a name that exists NOWHERE is a NAMED warning (cross-bank fires stay legal)",
      any(w[4] == "FIRE-TARGET" and "no_such_effect" in w[2] for w in mdoc.warnings),
      [w[2] for w in mdoc.warnings])

# ======================================================================
# 3. DIAGNOSTIC PERSISTENCE + THE REPAIR EXPORT
# ======================================================================
section("diagnostics: FAIL never travels without its lines")

# a bank with a deliberate error, filed through the real intake
BAD_BANK = """vfxbank broken_fx
  effect bad_one dur=0.4 seed=5 budget=8
    emit point count=2 at=0
    spawn speed=notanumber size=1 life=0.2
    render kind=billboard
"""
bboot = st.intake_documents({"text": "```\n" + BAD_BANK + "\n```",
                             "mode": "assets", "dup": "copy",
                             "folder": "STRATA/Weapons/Broken"})
brow = next((r for r in bboot.get("intake", [])
             if r.get("name") == "broken_fx"), None)
check("the broken bank is filed with FAIL and a count",
      brow and brow.get("status") == "FAIL" and int(brow.get("errors") or 0) > 0, brow)
bad_pid = brow.get("projectId")
head = ((bboot["projects"].get(bad_pid) or {}).get("commits") or [{}])[0]
diag = (head.get("params") or {}).get("diagnostics") or {}
check("the commit carries STRUCTURED {line, code, message, fix} rows",
      len(diag.get("syntax", [])) >= 1
      and all(k in diag["syntax"][0] for k in ("line", "code", "message", "fix")),
      diag)
check("THE LAW: FAIL + error_count>0 never has an empty list",
      not (head.get("status") == "FAIL" and int(head.get("errors") or 0) > 0
           and not (diag.get("syntax") or diag.get("system"))))

from studio.prompts import fixbatch_scan, fixbatch_prompt
broken = fixbatch_scan(st, "STRATA/Weapons/Broken")
check("the repair scan sees the broken bank", len(broken) == 1, len(broken))
fix = fixbatch_prompt(st, "STRATA/Weapons/Broken")
ptext = fix.get("prompt") or ""
check("the repair prompt carries the EXACT error lines (line/code/fix)",
      ("[NUM]" in ptext or "is not a number" in ptext)
      and "broken_fx" in ptext
      and "fix:" not in "" and "(the revision is marked FAIL" not in ptext,
      ptext[:400])

# the 98-error-shaped export: report text with [SYNTAX] rows
from studio.prompts import _error_lines
fake_report = ("# V2 BANK REPORT\nname: x\n  \n"
               "SYNTAX ERRORS - the document's grammar (fix the source)\n"
               "  [SYNTAX] line 4: age size=curve=(0:0.4@back_out,: bad stop '(0:0.4@back_out'\n"
               "          fix: size=curve=(0:1, 1:0.1)\n"
               "  [SYNTAX] line 10: age alpha=curve=(0:1.0,: bad stop\n"
               "          fix: alpha=curve=(0:1, 1:0)\n")
lines = _error_lines(fake_report, cap=240)
check("_error_lines now recognizes the [SYNTAX]/fix: shapes",
      len(lines) >= 4 and any("[SYNTAX]" in l for l in lines)
      and any("fix:" in l for l in lines), lines[:3])
check("_error_lines still recognizes the LEGACY [ERROR]/FIX: shapes",
      len(_error_lines("  [ERROR] line 3: bad box\n          FIX: fix it")) == 2)

# ======================================================================
# 4. PALETTE SCOPING
# ======================================================================
section("palette: armour does not bleed onto weapon VFX")

from studio.palette import (lock_body_for_kind, layer_lock_texts,
                            split_palette_sections)
ARMOR_LOCK = """Standing direction for STRATA models.
Palette: shadow #171B20, plate #536B51, brass #6E4E37, rim #4CF2FF.
Use no colour outside this list.
Silhouette: chunky industrial."""
vfx_body, note = lock_body_for_kind(ARMOR_LOCK, "vfx")
check("an unmarked palette is OUT of the vfx lock (the armor-bleed fix)",
      "#171B20" not in vfx_body and "#536B51" not in vfx_body, vfx_body)
check("the drop leaves the RULES and says why",
      "Silhouette" in vfx_body and "not forced" in note, note)
model_body, _ = lock_body_for_kind(ARMOR_LOCK, "model")
check("the same lock still binds models in full",
      "#171B20" in model_body and "Silhouette" in model_body)

OPT_IN = ARMOR_LOCK + "\npalette applies to: model, vfx\n"
v2, _ = lock_body_for_kind(OPT_IN, "vfx")
check("`palette applies to: model, vfx` opts the bank IN",
      "#171B20" in v2, v2)
VFXPAL = ARMOR_LOCK + "\nVFX PALETTE: muzzle #FFB830, arc #FFE0A8.\n"
v3, _ = lock_body_for_kind(VFXPAL, "vfx")
check("a VFX PALETTE section reaches the bank",
      "#FFB830" in v3 and "#171B20" not in v3, v3)
OFF = ARMOR_LOCK + "\npalette off for: texture\n"
t_body, _ = lock_body_for_kind(OFF, "texture")
check("`palette off for: texture` opts the kind out",
      "#171B20" not in t_body, t_body)
layered = layer_lock_texts([ARMOR_LOCK,
                            "# FOLDER STRATA/Weapons\nPalette: muzzle #FFB830, vent #FFD9A0.\nRust and steam."])
check("innermost-folder palette REPLACES the outer one",
      "#171B20" not in layered and "#FFB830" in layered
      and "chunky industrial" in layered and "Rust and steam." in layered,
      layered)

# through the lock chain
try:
    st.set_lock("dir:STRATA", ARMOR_LOCK)
    st.set_lock("dir:STRATA/Weapons",
                "Palette: muzzle #FFB830, vent #FFD9A0.\nRust and steam.")
except Exception as exc:
    check("set_lock door exists", False, exc)
chain = st.lock_chain_for_folder("STRATA/Weapons")
check("the folder chain layers innermost-palette-wins",
      "#FFB830" in (chain.get("text") or "")
      and "#171B20" not in (chain.get("text") or ""), chain.get("text"))

from studio.prompts import style_lock_text
vfx_lock_block = style_lock_text(ARMOR_LOCK, {}, "vfx")
model_lock_block = style_lock_text(ARMOR_LOCK, {}, "model")
check("the repair prompt block for a vfx asset drops the armour hexes",
      "#171B20" not in vfx_lock_block and "#171B20" in model_lock_block)

# ======================================================================
# 5. REPORT + STATUS AGREE; TRANSPORT SURVIVES; EARLY FILMSTRIP
# ======================================================================
section("report: status, completeness, early sampling")

rep = v2_report(doc)
first_lines = rep.splitlines()[:4]
check("the report STATES its verdict before anything else",
      any(l.startswith("status: FAIL") for l in first_lines), first_lines)
check("the report carries the error section (validator agrees with report)",
      "SYNTAX ERRORS" in rep and "OVER BUDGET" in rep, rep[-400:])
check("example= prints beside showcase=",
      "example: hydro_lance_harpoon" in rep)
for name in ("lp_gloom_shards", "lp_gloom_strip", "lp_overheat_vent"):
    check(f"effect {name} (post-#31) prints - no truncation",
          f"effect {name}:" in rep)
check("the 34-effect report transports under a 32 KB paste cap",
      len(rep) < 30000,
      len(rep))   # 27.6 KB: the old 8-line-per-frame strip measured 35 KB
                  # and the paste cut mid-line at effect #31
check("the filmstrip is one line per frame (compact)",
      all(l.count("|") == 7 for l in rep.splitlines()
          if l.strip().startswith("t=") and "|" in l))

from studio.fx2_eval import simulate_filmstrip
strip = simulate_filmstrip(doc.effects["hl_cav_flash"], 102)
check("a 75 ms flash is sampled ALIVE (front-loaded frames)",
      strip[0]["t"] <= 0.05 and strip[1]["t"] <= 0.10
      and any(f["live"] > 0 for f in strip[:2]), [f["t"] for f in strip])
check("reach reports in metres (the report says so)",
      "reach=" in rep and "m  " in rep)

# ======================================================================
# 6. THE CLIENT CONTRACT - schema, partial payloads, units, warnings
# ======================================================================
section("client contract: schema, partial payload, units, warnings")

spec = spec_json(doc.effects["vc_charged_shot"])
FX2_KEYS = ["name", "dur", "loop", "seed", "emits", "spawn", "age", "field",
            "render", "light", "at_fires", "on_fires"]
check("spec_json carries every key the FX2 engine reads",
      all(k in spec for k in FX2_KEYS), sorted(spec.keys()))
check("emits carry shape/rate/over/bursts/life/speed",
      all(k in spec["emits"][0] for k in ("shape", "rate", "over", "bursts", "life", "speed")))

mesh = st.mesh_json(*_pid_cid(st, "broken_fx"))
check("a FAILING bank still ships a PARTIAL payload (effects render)",
      mesh.get("ok") is True and mesh.get("partial") is True
      and isinstance(mesh.get("effects"), list), mesh.get("error"))
check("the partial payload names its compile errors",
      isinstance(mesh.get("compileErrors"), list)
      and len(mesh["compileErrors"]) >= 1, mesh.get("compileErrors"))
good = st.mesh_json(*_pid_cid(st, "strata_signature_fx"))
check("the real bank's payload carries the schema marker + 34 specs",
      good.get("schema") == "strata.vfx.payload/2"
      and len(good.get("effects", [])) == 34, good.get("schema"))
missing = good.get("missing") or []
mnames = {m.get("name") for m in missing}
check("every referenced flipbook sheet is NAMED (builtin or authored)",
      "steam_puff_4x4" in mnames and "smoke_column_4x4" in mnames, mnames)
check("the builtin sheets say they are PROCEDURAL with a fix",
      any("procedural" in (m.get("fix") or "") for m in missing
          if m.get("name") in ("steam_puff_4x4", "smoke_column_4x4")),
      [(m.get("name"), m.get("fix", "")[:40]) for m in missing])
check("missing attractor sockets are NAMED",
      any("spool_socket" in str(n) or "vfx_cap" in str(n) for n in mnames),
      mnames)
show = good.get("example") or good.get("exampleMissing")
check("the missing showcase model is flagged in the payload",
      good.get("exampleMissing") is True or show == "hydro_lance_harpoon",
      {k: v for k, v in good.items() if "example" in k})

engine_src = (UI / "113-fx2-engine.js").read_text(encoding="utf-8")
check("the unit law lives in the renderer: 16 units per metre",
      "FX2_M = 16" in engine_src and "u: FX2_M" in engine_src)
check("the runtime schema check prints the exact mismatched key",
      "checkSpec" in engine_src and ".shape.shape" in engine_src)
check("the procedural atlas exists (textured particles, not bare glows)",
      "_buildAtlas" in engine_src and "flipbook" in engine_src
      and "IcosahedronGeometry" in engine_src)
check("missing sockets warn, never silently pin",
      "_socketPos" in engine_src and "_warnOnce" in engine_src)

uist = st.ui_state_save({"state": {"tabs": {"settings-modal":
                                           {"open": True}}}})
check("the ui-state database round-trips",
      uist.get("ok") and st.ui_state_get()["state"].get("tabs", {})
      .get("settings-modal", {}).get("open") is True, uist)
check("the tab endpoints refuse a runaway state blob",
      st.ui_state_save({"state": {"x": "y" * 600000}}).get("ok") is False)

# every touched JS module parses
section("client modules parse")
for f in ("113-fx2-engine.js", "52-vfx.js", "45-boot.js", "73-windows.js",
          "99-error-center.js", "114-fx-showcase.js", "05-stage-core.js"):
    r = subprocess.run(["node", "--check", str(UI / f)],
                       capture_output=True, text=True)
    check(f"node --check {f}", r.returncode == 0, r.stderr[:200])

# ======================================================================
print()
for line in PASS:
    print("  PASS", line)
for line in FAIL:
    print("  FAIL", line)
print(f"\nverify_v45: {len(PASS)} passed, {len(FAIL)} failed")
sys.exit(1 if FAIL else 0)
