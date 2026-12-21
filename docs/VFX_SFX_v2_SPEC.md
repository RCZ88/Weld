# THE VFX/SFX v2 SPECIFICATION — strata.vfx.v2 / strata.sfx.v2

Build 2026.12.19-6. This is the shipped specification for the v2 banks:
what `studio/vfx2.py` accepts, what `studio/fx2_eval.py` measures, what
the manuals (`designbridge.prompt_vfx` / `prompt_sfx`) teach, and — since
2026.12.19-6 — what the CLIENT renders (`ui/js/113-fx2-engine.js`). The
four agree by construction — the operator's complaint was a prompt that
taught syntax the parser rejected; then a parser whose output the
browser never saw. The parser, the manual, this file and the viewport
are now the same document.

---

## 1. What v1 keeps (never rebuilt)

The v1 decisions that were right, kept verbatim: named effects as a
cross-asset contract (`fx=<name>` resolves against every bank in the
workspace), `showcase` (review on the rig that fires the effects, on the
transport), compound `group`/`layer` with per-layer `delay=`,
`hitstop_freeze`, over-lifetime `ramp=`/`size_curve=`, the compile-time
telemetry, and the WAV renderer. A v1 bank compiles through the UNTOUCHED
v1 parsers; a v2 bank may carry v1 statements in the same document — one
parse, one report, two channels of errors.

## 2. The v2 grammar (the summary; the manual carries the worked form)

```
vfxbank / soundbank documents may carry:
  track <id> [scalar|color|vec] [defaultEase=<ease>]   + key t= v= [ease=]
  effect <id> [loop] [dur] [seed] [budget] [cull] [lod0/1/2]
          [opacity=0..1] [thickness=n]     header defaults for every emit
    emit <shape> rate=<n/s> over=<t0>..<t1> [curve=<track>]
    emit <shape> count=<n> at=<t>          burst=<n>@<t> [n@t ...]
    spawn speed=40..80 dir=cone=62|sphere|+Z|(x,y,z) size=a..b life=a..b
          spin=-540..540 mass=a..b alpha0=0..1
          opacity=0..1 thickness=n          (the plain-words controls:
            opacity = how SOLID every particle draws, alpha0's alias;
            thickness = how MEATY - a size multiplier, the ribbon/beam/
            bolt width. Both take a..b ranges; effect-header defaults
            [opacity=] [thickness=] fill any spawn that does not)
    age size/alpha/color/spin/drag/gravityScale/emissive/width = <curve>
    field gravity=(x,y,z) drag wind | turbulence strength/scale/speed [curl]
          | vortex axis/strength/radius | attract at/strength/falloff
          | collide surface=ground bounce/friction [kill] | buoyancy
    render kind=billboard|oriented|velocity|mesh|ribbon|beam|bolt|flipbook
           |light|decal|distortion|fog   blend=add|alpha|premul   soft
           fresnel hdr uvscroll flipbook=<c,r,fps> tess widthOverLength
           noise orient sheet mesh=<id>   # kind= never chains '=' -
                                        # a mesh render: kind=mesh mesh=<id>
    light color=<#|track:> intensity=<n|track:> radius=<n|track:>
           flicker=<hz,amp> [shadows]
    at <t> fire <effect> [at=] [scale=] [seed=]
    on birth|death|collide fire <effect> [inherit=vel|color|size]
  cue <id> [dur] [loop] [gain] [pitch] [variance=p,g,d] [bus] [duck]
      [reverb] [distance] [occlude] [doppler] [priority] [maxVoices] [seed]
    layer <lid> at=<s> [gain] [pitch] [pan|track:]
      osc wave=freq sweep detune unison spread | noise:white|pink|brown
      env a h d s r + aCurve/hCurve/dCurve/rCurve
      filter type cutoff|track: q [env_amount env_time]
      lfo <lid2> wave rate depth phase target=freq|gain|cutoff|pan|pitch
      sample=<wav> [start] [rate] [loop]
    mod <src> -> <dst> amount= [curve=]
    at <t> stop | pitchbend= | sweep= | duckOther= | fire=
```

Curve literals `curve=(0:1.0@out_back, ...)` and ramps `ramp=(0:#hex, ...)`;
the ease vocabulary is `strata.ease/1` plus `bez(x1,y1,x2,y2)` — ONE
canonical set in every error, every manual (2026.12.20-10): linear
smooth step bounce ease_in ease_out ease_in_out back_in back_out
elastic_in elastic_out in_out_back (short aliases in out in_out in_back
out_back in_elastic out_elastic) and bez(x1,y1,x2,y2). There is no
`back_in_out` — the in/out back is `in_out_back`. An unknown ease is a
compile ERROR naming the line — no silent linear fallback.

Where curves are INLINE vs where they are NAMED tracks (stated,
2026.12.20-10): an inline `curve=(...)`/`ramp=(...)` spans the
NORMALIZED 0..1 particle age — `age` size/alpha/color/spin/drag/
gravityScale/emissive/width and `render widthOverLength`. A NAMED track
is the REAL-SECONDS envelope: `emit ... curve=<track-id>` (a named track
only — an inline curve on emit is a compile error naming the line) and
`light color=/intensity=/radius= track:<id>` (a colour track is
`track <id> color` + `key t= v=#hex`; a scalar track on `light color=`
is a loud warning). Track `key ... ease=` and per-key `v=1.0@<ease>`
take the same canonical ease set.

UNITS (stated, 2026.12.20-10): times in seconds; distances, radii,
`cull=` and reach in metres; `spawn speed=` in m/s; `field gravity=`
in m/s². The stage draws 16 voxels per metre (`FX2_M`) — author in SI,
never in voxels.

## 3. The static gates (compile-time, before anything runs)

* **predictedPeak vs budget=** — rate windows at their peak rate ×
  min(window, mean life) + burst counts + one level of `at fire` chains
  at half weight. Over a declared budget is an ERROR; no declared budget
  is a WARNING with the assumed budget (peak × 1.25, the first-conversion
  contract).
* **predictedQuads / predictedLights** per renderer kind (sprite kinds 1
  per particle; ribbon/beam/bolt pay their tessellation; a light is one
  dynamic light).
* **The temporal envelope** — attack (0 → peak emission), sustain,
  tail (last spawn → last death). A heavy (dur ≥ 0.6 s) with attack
  < 40 ms or tail < 300 ms is flagged `reads light`. Decals and
  ground-marks (render kind=decal, or an id saying decal/scorch/
  ground_mark) are exempt from the attack flag (2026.12.20-10) —
  appearing instantly is what a burn mark does; the tail flag
  still applies.
* **Determinism** — same `seed=` ⇒ identical filmstrip and identical
  predicted peak. The compile RUNS THE STRIP TWICE and compares; a
  mismatch is a SYSTEM error (the evaluator broke, not the document).
* **reach vs cull=** — predicted reach beyond the cull distance warns:
  it pops out of existence mid-air.
* **Voices vs maxVoices** — a cue is ONE voice (its layers mix into one
  buffer); `at fire` children are their own cue voices one level deep.
  Over cap is an ERROR.
* **Audio telemetry** — LUFS-ish integrated loudness (stated as an
  approximation), spectral centroid, peak dBFS, clipping PASS/FAIL,
  layer-offset verification, `variance` presence on repeat-heavy cues.

## 4. The craft rules (what the manuals teach)

Three-beat impact (flash 0-80 ms, core 80-250 ms, linger 250 ms+; the
missing linger is the #1 cheap tell). Weight is timing. Never one scalar
for a burst — a..b ranges everywhere, spin on debris. Flipbook over live
smoke at the tight draw budget. Every explosion gets a light. Debris must
bounce. Colour is element identity. Budget or it does not ship — never
raise the budget to make the error go away. Set `seed=` on anything
reviewed twice. Read the telemetry before answering.

Audio: layer body + texture + transient + tail; always `variance=` on
anything that repeats; filter sweeps are motion; loudness is relative
(-12..-6 dBFS regular, 0 dBFS reserved for the one boom); route every
cue to a bus.

Canonical bindings, both ends (2026.12.20-10): a weapon's muzzle
socket is `muzzle_tip` and a hand-weapon's fire clip is `hl_fire`;
the bank binds with exactly those (`showcase <weapon>
socket=muzzle_tip anim=hl_fire`) — `muzzle`, `muzzle_flash` and `fire`
do not resolve, and the showcase silently stands on the pivot.

## 5. Declined (with reasons)

GPU particle simulation (the engine is CPU-bound; Law 7's allocation
discipline). Runtime volumetric fire/smoke (flipbook baking is the
substitute). Screen-space distortion/refraction (full-screen pass).
Per-triangle particle collision (ground plane + coarse proxy only).
Per-voice convolution reverb (one shared reverb bus with send levels).
These are refusals with reasons in the table, not silent omissions.

## 6. The error classes (both generations, both tracks)

SYSTEM errors are the studio's own handling failures — the splitter
dropping documents, the cleaner eating legal lines, a compiler crash.
SYNTAX errors are the document's grammar. Every compile result carries
both lists; every report prints both sections; the intake response
carries `systemDiagnostics`. A compile that PASSES with system errors
present is labelled honestly, and a compile that CRASHES is a system
FAIL, never a document error.

## 7. The client rendering contract (2026.12.19-6 — THE FX ARE THE DISPLAY)

What the browser does with a compiled bank, so "the AI has full
customization" is a statement about the VIEWPORT, not just the report:

* **THE PAYLOAD.** `/api/mesh` on a v2 bank lists every effect as
  `{name, gen:'v2', shape, spec, seconds}` — `spec` is the whole recipe
  serialized by `spec_json()` (emits with shapes/rate windows/bursts,
  spawn ranges and dir modes, age curves incl. color ramps, fields,
  render kind/blend, light, at/on fires). v1 rows keep their resolved
  `def` and `gen:'v1'`. Sound banks mirror this on `cues` (`cue_json()`:
  layers with osc/noise/env/filter/lfo/pan, mods, at-actions, variance,
  bus). A MODEL payload merges `fx2`/`sfx2` (name → spec) from every
  workspace bank, and event `fx=`/`sfx=` references resolve through
  them FIRST — the model fires the real recipe.
* **THE RENDERER (`FX2`).** Every statement changes something visible:
  emit shapes seed positions; rate windows + `curve=` tracks scale
  emission; bursts land on schedule; spawn ranges randomize per
  particle (seeded — same `seed=` replays the same film); age curves
  drive size/alpha/colour/drag/gravityScale/emissive over each
  lifetime; every field applies per particle (curl turbulence, vortex
  swirl, attract pull, ground collide with bounce/friction/kill);
  ribbon/beam/bolt draw real line trails; `light` is a real
  THREE.PointLight with flicker and intensity tracks; `at fire` chains
  and `on birth/death/collide fire` reactions resolve CROSS-BANK through
  the showcase registry. Stated approximations: baked tracks render
  linear segments; `sample=` layers preview as filtered noise (the WAV
  export is the real render). The compile report stays the measurement
  authority — the viewport is the honest preview.
* **THE SHOWCASE.** Every vfx bank's effects fire on the stage in
  rotation — the open bank's first — with one soundbank cue per fire,
  on EVERY asset type (model, texture, structure, flora, prop, bank).
  The bank's own stage display is a small anchor pad the effects land
  on (the decorative emitter sculpture is retired); a bank with a
  `showcase`/`example` host still loads that model and fires on it.
  The FX SHOWCASE chip (bottom-left) names what is firing, counts the
  library, and carries pause/next; the stage FX/SFX toggles gate
  everything; the setting persists as `fxShowcaseOn`.
* **THE ONE-DOOR RULE.** v1 and v2 ride the same doors: one FX toggle
  gates both engines, one bank tab lists both generations (v2 rows
  preview FROM the spec), one `fireEvent` resolves fx2 first then v1,
  one `/api/mesh` payload carries both. A v1 bank that shipped
  yesterday renders byte-identically today.
