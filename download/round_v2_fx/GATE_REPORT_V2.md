# GATE REPORT — 2026.12.19-4 · THE VFX/SFX v2 ROUND

The three operator directives this round exists for, and the gates that
prove them, in the order they were demanded.

---

## PART A — "that fails to compile: something is wrong with either the
prompt or the parsing system"

### The diagnosis (the repro, on the pre-fix build)

`upload/failtocompileresutl1modelonly.txt` — a real six-document reply
(four `<<<DESIGN>>>`-wrapped weapons + a `​```vfxbank` fence + a
`​```soundbank` fence whose closing fence never came) — filed ONE asset
out of six, with zero errors anywhere. Two structural bugs in
`split_documents`, both silent:

| # | Bug | Effect on the real reply |
|---|---|---|
| S1 | `if docs: return docs` after the fence pass | The four sentinel-wrapped weapons and (via S2) the sound bank never became documents. "Fails to compile — 1 model only." |
| S2 | The fence pass required a closing ``` | The sound bank's block (the model dropped the closer) was deleted whole. |
| S3 | One error channel | The drops above were INVISIBLE — not compile errors, not warnings, nothing. |

Evidence: `step1_repro.json` + the first section of
`evidence/gates_v2grammar_scope.txt` (the repro script
`scripts/round_v2_repro.py` prints the same against any pre-2026.12.19-4
build).

### The fix — span-based splitting (studio/dsl.py)

`split_documents_audited()` recovers EVERY kind of block in ONE pass —
fences (closed or not), sentinels per block, BEGIN/END markers, slotmap
JSON, bare declarations — merged by position, deduplicated by
containment, never an early return. `split_documents()` is the audited
call (same signature, fixed behaviour); the audit also runs the previous
splitter beside it and reports what it would have dropped.

**GATE FX-A — the failing file, end to end (HTTP intake, real server,
real storage): PASS**

```
filed documents: 6
   strata_signature_fx        kind=vfx   status=PASS errors=0
   strata_signature_bank      kind=sfx   status=PASS errors=0
   hydro_lance_harpoon        kind=model status=PASS errors=0
   slag_caster_mortar         kind=model status=PASS errors=0
   voltaic_rail_carbine       kind=model status=PASS errors=0
   lumen_prism_projector      kind=model status=PASS errors=0
systemDiagnostics:
   [SYSTEM] SPLIT-DROP | the splitter dropped document(s) the reply held: (the honesty trail)
   [SYSTEM] FENCE-OPEN | fence opened here was never closed - recovered to EOF
```

All six compile clean (the eight model warnings are honest lint notes:
unused cues, unclosed loops — listed in the intake). The splitter edge
cases are regression-tested in `checks/verify_v38` (the fence-splitter
section): 63/63.

---

## PART B — "WHY HAVE YOU NOT SPLIT THE ERRORS PROPERLY? THE ERRORS OF
THE SYSTEM AND THE ERRORS OF THE MODEL SYNTAX SHOULD BE SEPARATED"

Two channels now, everywhere, owned by `studio/errors.py`:

* **SYSTEM** — the studio's own handling: dropped documents, recovered
  unclosed fences, compiler crashes. Reported even when the documents
  compile clean.
* **SYNTAX** — the document's grammar: unknown kinds, bad colours,
  duplicate names, stray tokens.

**GATE FX-B — the three behaviours, verified: PASS**

```
clean doc        -> PASS  syntax: 0  system: 0
grammar violation -> FAIL  syntax: 1  system: 0     report says "SYNTAX ERRORS"
compiler crash    -> FAIL  syntax: 0  system: 1     report says "SYSTEM ERRORS"
                   verdicts: {syntax: PASS, system: FAIL}
```

A crash is a system FAIL, never "[ERROR] input:" again. The prop track's
Diag objects (which crashed the first split — a pre-existing shape my
channel walked into) are mapped to rows by `errors.py`; the full
re-compile scope is 8/8 clean. The intake response carries
`systemDiagnostics`; the reports print both sections with class-labelled
headers.

---

## PART C — "ALSO IMPLEMENT ALL THESE FX STUFF, PLAN LIKE THE PROFESSIONALS"

`strata.vfx.v2` / `strata.sfx.v2` are implemented and measured
(`studio/vfx2.py`, `studio/fx2_eval.py`, `docs/VFX_SFX_v2_SPEC.md`).

**GATE V2-1 — v1 compatibility: PASS.** v1 banks route to the UNTOUCHED
v1 parsers; v1 statements coexist inside v2 banks. Byte-compat vs the
last shipped build: 291 files identical; the only diffs are this round's
intended list plus `structurebridge.py`, which carries the un-shipped
19-3 fullform work (not modified this round). `exports.py`, `52-vfx.js`,
`84-vfx-bank-card.js` — the v1 export and preview paths — IDENTICAL.

**GATE V2-2 — budgets: PASS.** The operator's worked vfx example
(their section 8, verbatim):

```
maul_ground_impact: peak=60/220 quads=41 lights=1 attack=58ms tail=950ms det=PASS
maul_shock_ring:     peak=30/40  quads=24 lights=0 attack=0ms  tail=550ms det=PASS
maul_dust_column:    peak=9/24   quads=9  lights=0 attack=62ms tail=950ms det=PASS
ember_rest:          peak=8/60   quads=8  lights=0 attack=0ms  tail=1400ms det=PASS
```

and the failure modes refuse loudly:

```
over budget   -> [SYNTAX] ... OVER BUDGET: predicted peak 60 > budget 10  (code BUDGET)
unknown ease  -> [SYNTAX] ... age size=curve=(0:1@woozle,...): unknown ease (code CURVE)
```

**GATE V2-3 — determinism: PASS.** Same seed ⇒ identical filmstrip and
identical predicted peak — the compile runs the strip twice and compares
(`det=PASS` above; a mismatch would be a SYSTEM error).

**GATE V2-4 — the maul envelope: PASS.** attack 58 ms (≤ 80), tail
950 ms (≥ 600), light spike via the intensity track decaying to 0 by
0.55 s. No `reads light` flags on the worked set (the measurement rules:
attack from t=0; streams without bursts exempt from the attack flag —
their tail still gates).

**GATE V2-5 — audio: MEASURED, honestly.** The worked cue:
voices 1/3 (a cue is ONE voice; layers mix into one buffer), loudness
-16.1 LUFS-ish, centroid ~3.0 kHz, layer offsets verified — and
clipping FAIL with the numbers, because the operator's own example mixes
four full-scale layers: that is the feedback loop doing its job, not a
pass to wave. The report carries the measurement either way.

---

## PART D — the scope feature ("the automation limited to a selected
folder; all the telemetry from that folder only")

**GATE FX-D — PASS** (`scripts/round_v2_gate_scope.py`):

```
scoped plan: scope stamp STRATA/weapons | visible 2 of 7
  find (no folder of its own) -> "2 asset(s) in STRATA/weapons/"   (inherited)
  rename stalker_mob_m (in mobs)  -> REFUSED (scope)
  move   stalker_mob_m            -> REFUSED (scope)
  rename hydro_spear_w (inside)   -> ok
after apply: the out-of-scope rename did NOT happen; the in-scope one did
unscoped plan: no stamp, rename works exactly as before
```

Server: `scopeFolder` at the plan top level; reads inherit; writes
outside are refused in preview AND apply; the report stamps folder +
visible/total; the operator's Plan Studio pick OVERRIDES the plan's own
declaration (the fence belongs to the operator), and the difference is
SAID. The plan prompt teaches it. UI: a folder-scope picker in the Plan
Studio, a SCOPE chip in the runner, relay continuation inherits the
fence.

---

## PART E — display modes ("the proper management of the different
modes of how a component is able to be displayed")

`ui/js/112-display-modes.js`: one registry, every door. Per-track modes
with defaults and surfaces (stage/card/window), remembered per
(asset, surface); window headers gain a MODE pill cycling the legal
modes; the registry is data, so no door invents a private list. Registered
in `ui/index.html` load order; `node --check` clean.

---

## The check suite (the whole studio, not just this round)

verify_all 42/42 · v36 65/65 · v38 63/63 (was 62/1 — the failing scope
re-compile check now passes) · v39 91/91 · prompt_ops ALL · filing ALL ·
v28 ALL · v29 31/31 · v31 20/20 · v32 40/40 · v33 55/55 · v35 80/80 ·
v37 54/54.
