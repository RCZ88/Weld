# The Studio package — module map

The server used to be one 7,600-line `studio_server.py` and the UI one
12,000-line `index.html`. Both are now split so an agent (or a human) can
find and edit the piece it means to touch without loading everything else.
The code itself is unchanged in behaviour; only its location moved.

```
studio_server.py          thin entry: argparse + main() (~180 lines)
studio/
  __init__.py             package doc + bundle-root path bootstrap
  config.py               DEFAULT_SETTINGS (UI + engine defaults)
  util.py                 png_dims, now_iso, now_hhmm, safe_slug
  seeds.py                seed assets for a fresh workspace
  dsl.py                  reading design text: sentinel extraction, document
                          splitting, track/kind detection, folder paths
  extract.py              pulling JSON and zone blocks out of AI replies
  palette.py              hex parsing, palettes, nearest-colour matching
  compile_bridge.py       bridge to designbridge.py / structurebridge.py
  payload.py              viewport payloads: mesh, slots, structure lights
  styles.py               style locks, budgets, constraint text
  blockshape.py           one-block-shape envelope measurement
  guides.py               long prompt text constants (pure text, no logic)
  prompts.py              the master asset-build prompt + folders/jsonpick
  prompts_batch.py        batch JSON round trips: slotmap, block shapes
  runbook.py              the runbook: one AI plan, executed step by step
  context.py              strata.context.v1: the studio's own live context
                         package for a task (the relay's first message)
  storage/                StudioStorage, one mixin per concern
    base.py               SQLite schema, settings, bootstrap state
    compile.py            compile + commit pipeline, artifacts, selfcheck
    intake.py             intake, rename rounds, bulk actions, batches
    projects.py           assets, folders, branches, workspaces
    textures.py           textures, colour slots, slotmap planning, shapes
    artdir.py             palettes and scoped style locks
    meta.py               per-asset meta, block plan, animation merges
    exports.py            exports, zips, mesh json, LLM relay
    scopebatch.py         (2026.12.16-7) the SCOPE & BATCH audits + the
                          dependency-ordered folder compile
    actions.py            (2026.12.17-1) THE ACTION LEDGER - one row per
                          mutation, capture helpers, filters, undo-to
  telemetry.py            (2026.12.16-7) compile telemetry: fx filmstrips
                          + particle/luma ceilings, sfx dBFS + envelopes
  vfxbank.py / soundbank.py
                          the bank grammars: showcase directives, compound
                          groups + layers, bolt/ribbon, the shared params
  http_api.py             every /api route + static file serving
```

`designbridge.py` and `structurebridge.py` stay single files on purpose:
they paste straight into an AI code sandbox, so they are never split.

## The UI

```
ui/index.html             layout only: head, panels, modals, script order
ui/css/studio.css         design tokens, pods, form overrides, keyframes
ui/js/01-api.js … 45-boot.js
                          the app, as ordered classic scripts sharing one
                          global scope (the load order in index.html IS the
                          dependency order; do not reorder)
```

Number prefixes carry the load order: `01-api` (backend adapter) loads
first, `45-boot` last. Everything in between is grouped by feature —
stage (`05`–`09`), library views (`15`, `38`–`44`), the runbook door
(`46-runbook.js`), the scene/vfx engines (`50`, `51`, `52`).

`52-vfx.js` is the motion & vfx engine: one pooled additive particle
system with a recipe per fx kind, camera shake for `camera` events,
synthesized cue blips for `sfx` events, and the fired-event log. It speaks
through the global `VFX`; the playback engine in `05-stage-core.js` fires
events as the playhead crosses them (scrub crossings included) and renders
the scrubber markers. `window.StudioAudio` (same file) is the singleton
AudioContext, resumed on the session's first gesture.

The 2026.12.16-7 modules: `102-bank-tab.js` (the BANK tab, the transport
bar, the showcase demo, the audiovisual drawer), `103-clip-hover.js` (the
detached clip mini-preview), `104-scope-batch.js` (the SCOPE & BATCH
view), `105-history-calendar.js` (the HIST activity calendar),
`106-quality-strip.js` (the header's CX/WT strip).

## Endpoints worth knowing

Everything the UI calls is in `http_api.py`. The newer ones:

| Route | What it does |
|---|---|
| `POST /api/runbook/prompt` | the prompt that teaches the runbook format, with real assets/folders/textures listed. `{"manifest": true}` lists its sections with sizes; `{"sections": [...], "folder": "...", "task": "...", "nameLimit": N}` assembles only the asked-for parts (the AUTOMATE stepper's door) |
| `POST /api/runbook/preview` | dry-run a whole plan, step by step, nothing written |
| `POST /api/runbook/apply` | execute the plan in order; one failure does not stop the rest |
| `POST /api/slotmap/prompt` | the colour→texture prompt — always the multi-asset v2 shape, scoped by the ask |
| `POST /api/slotmap/preview` / `apply` | validate (or write) colour bindings, one asset or many |
| `POST /api/jsonpick/prompt` | which-assets-to-export JSON prompt (built server-side now) |
| `GET /api/manuals` | (2026.12.16-3) the Manual Packer's registry: every context-free reference manual (incl. MOVING/CUT/COPY) with its honest size, grouped for the panel |
| `POST /api/manuals/build` | (2026.12.16-3) combine the ticked manuals + an optional operator note into ONE one-way prompt — no door accepts a reply to it |
| `POST /api/animate/prompt` | the clips-only prompt: real bones, existing clips and fx, the combat syntax (events, eases, fx kinds) |
| `POST /api/animate/apply` | merge clips (+ events + fx lines) into the head revision, geometry untouched |
| `GET /api/export/<pid>/<cid>/cues` | the event cue sheet (`_cues.json`) for audio banks and gameplay code |
| `GET /api/shape/controls?folder=` | (2026.12.16-7) the resolved shape budget for a folder + the scope ladder that produced it (the header quality strip) |
| `POST /api/scope/audit` | (2026.12.16-7) the four folder audits (slotmaps / animations / vfx & sfx policy / style budget) for a folder + depth — read only |
| `POST /api/scope/compile` | (2026.12.16-7) COMPILE SCOPE: every asset under the folder re-verified in dependency order (textures -> banks -> geometry), in place |
| `POST /api/textures/import` | (2026.12.16-7) the AI's texture door: name + folder + base64 PNG (+ optional material/emissive PNGs); the material map auto-derives from luminance when omitted |
| `GET /api/query` | (2026.12.16-7) the temporal operators: `modified_within_days`, `created_within_days`, `date_from/to`, `folder`+`depth`, `kind` lists, `sort_by=updated_at_desc` |
| `POST /api/actions` | (2026.12.17-1) THE ACTION LEDGER - every mutation, filtered by kind/date/project/search/undone |
| `POST /api/actions/undo-to` | (2026.12.17-1) roll the whole undo stack back to a chosen ledger row |

## Regeneration checks

After touching the server:

```
python3 studio_server.py --port 8765 --workspace /tmp/ws   # boots?
```

Then walk the endpoint families in `http_api.py` the UI depends on: compile,
intake, the slotmap round trip (multi-asset, unknown asset, unknown
texture), the runbook round trip (a good plan and a broken one), and the
export/zip routes. `python3 studio_server.py --audit` re-verifies every
stored revision against the compiler.
