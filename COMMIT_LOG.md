# DesignBridge Studio — Commit Log (per day)

One commit message per build round, grouped by day, so progress is
trackable at a glance. Format: `type(scope): subject` plus the body a
`git log` would show. Rounds are the versions in `CHANGELOG.md`
(`YYYY.MM.DD-N`); the same stamp is the UI build, `/api/health` and
`DB_BUILD`.

---

## 2026-12-16 — the architecture round (7 rounds)

**2026.12.16-7 — feat(stage,scope,grammar): the stage routes by asset kind, folders become scopes, time becomes a filter**

```
feat(stage,scope,grammar): the stage routes by asset kind, folders become scopes, time becomes a filter

WORKSTREAM 1 — viewport routing & audio
- vfxbank on stage: dark studio backdrop (#111418); soundbank: waveform
  totem; the showcase rig loads when the bank names one
- bank transport bar replaces VIEW/DISPLAY/LIGHT for banks: play/pause/
  loop, 0.25x slow-mo, showcase host picker (model + socket/bone + clip,
  live-overridable), trigger-on-anim-event, active STAGE stack
- StudioAudio singleton AudioContext, resumed on first pointerdown/
  keydown, so the first cue is never lost to the autoplay policy
- the scrubber fires the events it crosses (forward scrubs, like a
  video player)

WORKSTREAM 1 — the BANK tab
- vfxbank/soundbank leave BUILD's last 120px: full-height internally
  scrollable right-dock tab, PLAY ALL SEQ / PLAY STACKED / export /
  prefix filter pills, cue cards with play, loop, + STAGE, live sliders;
  compound groups render their layers + delays; auto-selects for banks

WORKSTREAM 2 — top nav & model cards
- quality strip in the header: CX 1-5 (default 5, up from 3) + WT,
  synced to the folder's shape scope; hover names the governing scope;
  clicks write the folder scope
- library cards badge BONES / CLIPS / FX / SFX from compiled counts;
  BUILD gains the FX & SFX drawer with one-click auditions
- clip hover is a detached 240x240 mini renderer (cloned rig, event
  ticks, muted-by-default audition) — the main viewport is never touched

WORKSTREAM 3 — image-as-texture
- import_texture (API + MCP): name, folder, image_base64, target,
  optional material/emissive PNGs; material map auto-derived from
  luminance (height normals + roughness) when omitted; pure-stdlib PNG
  decoder (RGB/RGBA/gray/palette, all 5 filters)
- slot bindings accept objects: {tex, projection, scale, metallic,
  roughness, emissive} through slotmap.v2, the bind modal and scoped
  defaults; mesh payload + materials sidecar carry them

WORKSTREAM 4 — mixed batches
- the fence splitter reads fences that NAME their document
  ("```texture rust_plate" was invisible to the old pattern — a named
  5-fence batch mangled into one doc named after its first statement)
- JSON fences (strata.slotmap.v2) ride the same paste
- compile order: textures -> banks -> geometry -> slotmap binds
- receipt gains the horizontal type ribbon (ALL · TEXTURES 2 · VFX 1 +
  grouped PASS/FAIL chips, click-to-inspect, capped 112px) + typeCounts

WORKSTREAM 5 — scope & batch
- new scoped keys: shape_controls, required_animations (anim_lock
  alias), vfx_policy, sfx_policy — deep-merged up the closest-scope
  ladder
- SCOPE & BATCH view (header door): folder + depth (0/1/2/all) with
  matched counts; SLOTMAPS / ANIMATIONS / VFX & SFX / STYLE & BUDGET
  audits; COMPILE SCOPE re-verifies the subtree in dependency order

WORKSTREAM 6 — temporal
- query doors (GET/POST/plan op, one implementation) accept
  modified_within_days, created_within_days, date_from, date_to, folder
  + depth, kind lists, sort_by=updated_at_desc
- MCP tools: query_assets, import_texture
- HIST tab gains the activity calendar: 7-column month grid,
  kind-coloured dots, TODAY/24H/3D/7D pills, drag ranges, SELECT RANGE /
  EXPORT ZIP / SEND TO SCOPE

WORKSTREAM 7 — grammar & telemetry
- showcase <model> [bone=] [socket=] [anim=] [loop=] on both banks,
  validated against the real model (socket/bone/anim fit reported)
- new fx kinds: bolt (segments/jitter/branch/flicker), ribbon
  (width_start/width_end/texture)
- over-lifetime curves: ramp=(0:#FFF,0.35:#1CE8FF,1:#1E3A8A),
  size_curve=(...), drag=, hitstop_freeze=
- compound groups: group <name> + layer ... delay= (ms choreography) on
  both banks; events fire them with fx=/sfx= like any cue
- compile telemetry: fx → peak particles, max radius, peak luma, 5-frame
  ASCII filmstrip, arena overlap warning; sfx → peak/RMS dBFS, clip
  PASS/FAIL, 20-char envelope (from the WAV-export synth)
- prompts teach all of it; bank prompts carry the folder's vfx/sfx
  policy; model prompts state the shape budget (CX 5 default)

fix(splitter): named fences split; fix(slots): the slots compile passes
the bank library (a model referencing bank cues read as "no slots");
fix(audio): first-gesture unlock

Verified: verify_v38 (63), verify_all (40), v35 (79), v36 (65), v37 (54),
node --check on every touched module, live HTTP walk of the full round.
```

**2026.12.16-6 — fix(textures): mapping that tells the truth, and paint that goes where you say**

```
fix(textures): mapping that tells the truth, and paint that goes where you say

- every stage build reports: TEXTURES ON toast, or the error center
  opens with THE MODEL WEARS / THE BINDINGS NAME and the fix
- slots card shows the effective binding per colour with source chips
  (OWN / FOLDER / STUDIO DEFAULT) + unmatched + dropped sections
- slotDrops ride the mesh payload; bind modal offers the model's own
  colours as one-click chips
- per-layer PBR: metallic=/roughness=/emissive= on rect, spot, band, px
  and grid; emissive exports its own <name>_emissive.png
- the ASCII grid: legend + 16 rows of 16 chars paints a tile in 17 lines
- toroidal noise: wrap=true on noise and veins (edge-to-edge tiling)
- texture_scope accepts a LIST of folders; MAP TEXTURES spans catalogues
- prompt_texture teaches WHY TEXTURES TURN OUT GRAINY (never noise on
  mechanical/armour; clean pixel art instead)

Verified: verify_v37 — 54 assertions (compiler, wiring, live walk) +
browser evidence.
```

**2026.12.16-5 — feat(banks): the banks come out of hiding — identity, examples, and the explained source**

```
feat(banks): identity, examples, and the explained source

- a compiling bank is no longer drawn as a failure: the stage shows the
  example model (example=<model>) or the bank's own stand-in (waveform
  totem / emitter ring)
- lenient declarations: `sfx <name>` and `fx <name>` declare banks; a
  declaration-less bank is named after its first cue, warned not killed
- fence extraction keeps a declaration line that IS the fence's first
  line (```vfxbank foundry_fx example=press)
- guess_kind knows the sfx/vfx vocabulary; same-line sfx syntax parses
- SOURCE tab: the explained source — every line says what it is, hover
  for the one-line meaning, expand for the full translation with
  cross-references (which event fires which effect, which bank a cue
  came from); default closed
- vfxbank/soundbank reports carry the example model; payloads resolve
  exampleProjectId/exampleCommitId; models merge bank fx/sfx defs

Verified: verify_v36 — 64 assertions + browser evidence.
```

**2026.12.16-4 — feat(errors): the error center, and every error becomes usable**

```
feat(errors): the error center, and every error becomes usable

- THE ERROR CENTER: a persistent drawer (not a 5-second toast) for
  every error the studio surfaces — source, the fix, copy, open-the-
  asset, paste-the-fixed-reply; an error history with what fixed it
- covers every error type: compiles, intake, settings (folder settings
  included), exports, plans
- CONTROLS: the visible keymap with rebinding (find what E does, change
  it) — persisted per browser
- the changelog UI parses into per-version sections, selectable,
  collapsible
- history tidy: grouped by day/action with colour coding + filters
  (date, action, model, project); paste icon renders as an icon
- scene multi-picker for loading several models; source editor fill
- syntax colouring: the shadow that stuck is gone; committed reads
  dimmer, editable reads clear; every input covered (settings JSON
  included); the Y axis is used properly

Verified: verify_v35 — 79 assertions + browser evidence.
```

**2026.12.16-3 — feat(prompts): the manual packer (many manuals, one prompt, one way)**

```
feat(prompts): the manual packer (many manuals, one prompt, one way)

- THE MANUAL PACKER: search every manual, tick several, one combined
  one-way prompt — separate from the main edit/input cassette
- prompts tab gains its own door + shelf row for the packer
- the packed prompt is copy-only (nothing expected back)

Verified: evidence pack (packer open / ticked / prompts door) +
verify additions.
```

**2026.12.16-2 — fix(anim): the clip picker keeps the wheel (scroll and click, fixed)**

```
fix(anim): the clip picker keeps the wheel

- the clip picker popup takes the wheel: scrolling the list no longer
  closes the popup (the self-scroll guard) or zooms the viewport (focus
  ownership); arrows/PgUp/PgDn/Home/End work on the list
- anchored placement, screen-clamped, outside-click/Escape close

Verified: evidence (picker open + scrolled) + regression run.
```

**2026.12.16-1 — feat(roundtrip): the ask row, the unmapped updater, the complete world view, and split-file copies**

```
feat(roundtrip): the ask row, the unmapped updater, the complete world view, split-file copies

- THE ASK ROW: what the operator wants, in one line, riding the prompt
- the unmapped updater: new assets with unbound colours ask to update
  the mapping immediately, with the library's own votes as suggestions
- the world view shows the complete canvas
- cut/copy-by-JSON moves entries (with the move/moving prompt + JSON
  entries, searchable)

Verified: regression suite + evidence.
```

---

## 2026-12-15 — the creator's round (4 rounds)

**2026.12.15-4 — feat(creator): spatial textures, per-face tiles, the live compiler, leaner AI rounds**

```
feat(creator): spatial textures, per-face tiles, the live compiler, leaner AI rounds

- textures gain spatial layers (rect/spot/band/px) + per-face sections
  (up/side/down tiles)
- the live compiler: direct DSL edits recompile on save from the SOURCE
  tab
- faces bind per-face in the viewport; the slots card carries faces
- leaner AI rounds (smaller context, same contracts)

Verified: verify_v34 + evidence.
```

**2026.12.15-3 — feat(console): global popovers, generic lighting, the bindings studio, IDE colour**

```
feat(console): global popovers, generic lighting, the bindings studio, IDE colour

- dock popovers float free of the pill (viewport-clamped, never clipped)
- generic lighting rig for every asset kind (the sun, exposure, sky)
- the bindings studio: scoped texture bindings with a real editor
- IDE-style colour on every source surface

Verified: verify_v33 + evidence.
```

**2026.12.15-2 — feat(library): the library navigator, the playback rack, MULTI-EDIT**

```
feat(library): the library navigator, the playback rack, MULTI-EDIT

- the library navigator: find/filter the whole tree, visual grid
- the playback rack: duration, key ticks, ms readout, hover time
- MULTI-EDIT: several assets, one instruction, one paste back

Verified: verify_v32 + evidence.
```

**2026.12.15-1 — feat(sessions): continuous sessions, the physics layer, the inline AI round-trip**

```
feat(sessions): continuous sessions, the physics layer, the inline AI round-trip

- continuous automation sessions: the multi-round container around the
  plan runner, with context packages and copy-back prompts
- the physics layer on the world canvas
- the inline AI round-trip (paste reply -> apply -> report, in place)

Verified: verify_v31 + evidence.
```

---

## 2026-12-06 — type control, the world language, the AI loop (6 rounds)

**2026.12.6-6** — `feat(types): type control, copy the problems, the nature pipeline` — AUTO tracks hold several kinds; the copy-the-problems prompt; the flora/botany pipeline. (verify_v32-era additions)

**2026.12.6-5** — `fix(world): the world-ops expression language — fixed, taught, loud` — world expressions compile with real diagnostics; the manual teaches them.

**2026.12.6-4** — `feat(context): the context contract, the box-only rule, THE AI LOOP` — the context package contract; strata.geometry.v1 enforcement; THE AI LOOP (the studio-driven round trip).

**2026.12.6-3** — `fix(boot): the boot the 12.6-2 build never had, the freeze killed, the console filled` — boot veil, progress, the console filled with real state.

**2026.12.6-2** — `feat(vfx): the VFX track, BATCH CUSTOMIZE, one grammar everywhere, the action matrix` — vfxbank as a first-class track; BATCH CUSTOMIZE; the action matrix.

**2026.12.6-1** — `feat(tabs): the corner tabs bar back, the deduplicated header, the PROFILER, imports that count out loud` — corner tabs; one header; the profiler; import progress ("3 / 12 · tower_keep").

---

## 2026-12-05 — the studio's own mark (4 rounds)

**2026.12.5-4** — `fix(css): the frozen stylesheet that broke the header, found and fixed at the root`

**2026.12.5-3** — `feat(header): the header un-crushed, the batch menu at parity, the clip picker, db.settings.v1, two engine specs`

**2026.12.5-2** — `feat(undo): the import ledger, undo for (almost) everything, a measure mode, the studio's own mark, the GCD stacking grid`

**2026.12.5-1** — `feat(ui): the dropdowns close, the badge moves in, the lamps grow, a download that shows its work`

---

## 2026-12-04 — one module per feature (10 rounds)

**2026.12.4-10** — `feat(settings): one Plan Studio screen, one SETTINGS page with scopes, exports that follow a mapping`

**2026.12.4-9** — `fix(ux): the runaway paste stopped, one Plan Studio, folders that select, dropdowns you can type into`

**2026.12.4-7** — `feat(sound): the dead button brought to life, a lighting rig both hands can drive, sound as an asset`

**2026.12.4-6** — `feat(filing): ONE filing module everywhere, the batch repair says "the fixed versions"`

**2026.12.4-5** — `fix(state): the stale-browser fix, dormant tabs that come back, true/false`

**2026.12.4-4** — `fix(windows): one fixed minimize/close pair, a real tab bar`

**2026.12.4-3** — `feat(geo): the collapse fix, geometric primitives, the bundle cleaned`

**2026.12.4-2** — `feat(flora): the flora track, geometry-aware validation, the relay gaps closed`

**2026.12.4-1** — `feat(ops): every studio feature is now an op an AI can plan for`

---

## 2026-12-03 — the relay loop

**2026.12.3-2** — `feat(relay): the relay loop — the AI does the work, you carry the paper`

**2026.12.3-1** — `feat(edit): replace, not just add; windows that move and fold`

---

## 2026-12-02 — batch everything; the craft layer

**2026.12.2-5** — `feat(world): the world, the whole library, the batch door on the selection`

**2026.12.2-4** — `feat(batch): batch everything; the craft layer; docks, not overlays`

**2026.12.2-3** — `fix(popups): no popup past the screen; the plan prompt, in steps`

**2026.12.2-2** — `feat(catalog): the catalog contract — a library of any size, the folder you meant, the identity card`

**2026.12.2-1** — `feat(world): the world builder, the daylight channel, the numbers made real`

---

## 2026-12-01 and earlier

**2026.12.1-2** — `feat(locks): the locks page, forward; the folder menu, styling`

**2026.12.1-1** — `feat(automate): the automation, seen; the read side, asked`

**2026.11.30-3** — `feat(safety): data safety, the CAD/AUTOMATE sidebar, batch mapping`

**2026.11.30-2 and earlier** — the studio's founding rounds: the DSL
compiler wiring, the versioned storage engine, the first prompt
round-trip, the first exports. See `CHANGELOG.md` tail.
