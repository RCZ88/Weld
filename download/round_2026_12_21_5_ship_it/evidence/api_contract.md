# CONTRACT — build 2026.12.21-5 ("the ship-it round")

Working contract for the swarm. The server side (built by the lead) guarantees
the shapes below. Frontend agents code against THIS document, not against
memory of the old endpoints.

Build stamp everywhere: `2026.12.21-5` (studio/http_api.py BUILD_ID).

---

## 1. LIVE RUN — the runner can watch steps land one by one

`POST /api/runbook/apply` with `"live": true` in the body (plus the usual
text/from/to/taskGroupId/taskTitle/scopeFolder) returns IMMEDIATELY:

```json
{ "ok": true, "job": "rb8f2a11c", "total": 12, "from": 1, "to": 6 }
```

Poll while it runs:

`POST /api/runbook/live` with `{"job": "rb8f2a11c"}` →

```json
{
  "ok": true,
  "running": true, "failed": false, "error": "",
  "from": 1, "to": 6, "total": 5,          // total steps in this page
  "ran": 3, "failedCount": 1,
  "rows": [ ...step rows finished so far... ],
  "result": null                           // the full apply result once done
}
```

Each row (also the rows inside `result.steps`) now carries:

```json
{
  "op": "compile", "title": "3. compile", "ok": true,
  "detail": "filed v3 as PASS", "ts": "2026-12-22T10:14:03",
  "ms": 412,                              // NEW: elapsed of THIS step, int
  "state": "done",                        // NEW: done|failed|read|ask|note|notrun
  "target": "wpn_cutter_mk1",             // NEW: asset name / folder path / ""
  "changes": [ ... ],                     // unchanged (per-step change cards)
  "data": ...                             // read ops only, unchanged
}
```

`state` values: `done` (write op ok), `failed` (ok=false), `read` (read op
finished ok), `ask` (ask_human/relay/prompt stops), `note` (note/stage/open
flow rows). When `running` is false and no `error`, `result` holds the exact
same payload today's synchronous apply returns — absorb it exactly like
`absorbPlanResult` does now (it still contains steps/counts/projects/...).

Legacy: apply WITHOUT `live:true` behaves exactly as before (synchronous).
The runner should USE live mode for auto pages so the sidebar can paint rows
while the server works.

## 2. ROUND REPORT — a lost report can be re-fetched by round number

`POST /api/sessions` with:

```json
{"action": "round_report", "sessionId": "task-2026-12-21", "number": 3}
```

→

```json
{
  "ok": true,
  "round": {
    "number": 3, "status": "complete",
    "startedAt": "…", "completedAt": "…", "wallMs": 84213,
    "counts": {"done": 12, "failed": 1, "answers": 0},
    "answers": [ {"question": "...", "answer": "...", "relay": false} ],
    "report": { "format": "strata.report.v2", "steps": [...], "partial": false },
    "partial": false,
    "reportSource": "db"                    // db | file | ledger
  }
}
```

Guarantees:
- `report` is NEVER empty when the round's counts show steps ran. If the
  stored payload was truncated/corrupt/missing, the server reconstructs the
  steps[] from the per-page automation ledger and sets `partial: true`
  (the report object also carries `"partial": true` at top level).
- `reportSource: "file"` = the full report was recovered from the sidecar
  json file (nothing was lost). `"ledger"` = reconstructed partial.
- `number` may be omitted → the latest round of that session.

The session `get` action returns the same recovery for every round
(`r.report` may have `partial:true`; rounds carry `wallMs`).

## 3. PLAN OPS CATALOGUE — categorized, for the AUTOMATE panel

`GET /api/runbook/ops` →

```json
{
  "ok": true,
  "budgetRevision": "2026.12.21-5",
  "categories": [
    { "name": "BUILD", "ops": [
        {"op": "compile", "fields": "asset, source, note?", "does": "…"} ] },
    { "name": "CHANGE", "ops": [ "create", "folder", "rename", "move",
      "move_folder", "copy", "track", "compile", "animate", "sequence",
      "slotmap", "texture_intent", "resize", "blockshape", "scope",
      "anim_lock", "style_lock", "settings", "customize", "scene", "world" ] },
    ...
  ]
}
```

Categories (exact names): `BUILD` (create, folder, compile), `CHANGE`
(animate, sequence, slotmap, texture_intent, resize, rename, move,
move_folder, copy, track, blockshape, customize, scope, anim_lock,
style_lock, settings, scene, world), `READ & CHECK` (find, query, inspect,
validate, errors, lint, selfcheck, coverage, audit, snapshot, size, context,
world.validate, revisions, report), `EXPORT & DOWNLOAD` (export),
`STAGE & FLOW` (stage, note, open, ask_human, relay, prompt, role, restyle,
fixbatch), `MAINTAIN` (cleanup, delete). Each op carries `fields` and `does`
verbatim from the registry.

## 4. AUTOMATION HISTORY — one entry in full

`POST /api/automation/history` with `{"action":"get","id": 42}` →

```json
{ "ok": true, "entry": { "id": 42, "at": "…", "kind": "plan", "summary": "…",
  "ok": true, "counts": {...}, "signature": {...}, "taskGroupId": "…",
  "taskTitle": "…", "steps": [ ...full step rows incl. target/ms where present... ] } }
```

`list` action unchanged. Every entry's steps now also carry the changed
asset NAMES: steps[i].changes = [{name, track, head, status}] (bounded to 24
per step) so panel totals can count ASSETS TOUCHED without extra calls.

## 5. EXPORT LAYOUT (FEATURE 1) — plan step + direct door

Plan step:

```json
{"op": "export", "assets": ["wpn_cutter_mk1"], "formats": ["glb", "json"],
 "scope": "head",
 "layout": "{track}/{folder}/{asset}/{asset}_v{rev}.{ext}",
 "root": "exports/engine_handoff",
 "manifest": "manifest.json",
 "collision": "suffix"}
```

- `layout` optional. Default (no layout) = today's flat file names.
- tokens: `{track} {folder} {asset} {id} {rev} {ext} {kind} {date} {seed}`.
  `{folder}` = the asset's library path with the leading root folder
  stripped (STRATA/Weapons/Official/Ladders -> Weapons/Official/Ladders).
  Unknown token = hard error naming it. `..` / absolute segments = refused.
- `collision`: suffix (default) | overwrite | fail.
- `root` is relative to the workspace (or absolute), default `exports/`.
- `manifest` names the manifest file written at the layout root
  (default `manifest.json`; `manifest: ""` disables it).
- Files resolve the HEAD by default (`scope`), honoring head|all.

Direct door for the UI: `POST /api/export/layout` with
`{"ids":[...], "formats":["glb"], "scope":"head", "layout":"…", "root":"…",
"manifest":"manifest.json", "collision":"suffix"}` →

```json
{ "ok": true, "files": [ {"path": "model/Weapons/.../x_v1.glb", "bytes": 8123,
                          "asset": "wpn_cutter_mk1", "rev": "v1"} ],
  "root": "/abs/path/exports/engine_handoff",
  "manifestPath": "…/manifest.json", "manifest": { ...the manifest object... },
  "skipped": [ {"asset": "name", "rev": "v1", "msg": "the exact error incl. tag"} ] }
```

The manifest object per asset: name, id, track, revision, files[{path,
bytes, format}], verdict, bounds {vox, metres}, colourBindings {hex ->
texture}. See FEATURE 1 acceptance in the round brief.

## 6. PRE-FLIGHT (FEATURE 2) — plans are validated before they run

`POST /api/runbook/apply` (and preview) on a plan with BLOCKING shape
problems returns HTTP 400:

```json
{ "ok": false,
  "error": "the plan was refused before any step ran: step 3 (compile) - a compile step needs \"source\" with the full document",
  "issues": [
    {"step": 3, "op": "compile", "blocking": true,
     "msg": "a compile step needs \"source\" with the full document",
     "fix": "add \"source\": \"model …\" to the step"},
    {"step": 7, "op": "animate", "blocking": false,
     "msg": "keys target bone 'arm_r' but wpn_cutter_mk1's current source has no such bone",
     "fix": "bones: root, torso, arm_l — fix the name or compile new geometry first"}
  ] }
```

The runner must render this inline (which step would have failed, the fix),
not as a toast. `{"op":"validate_plan","plan":{...}}` also exists as a
standalone read op returning the same `issues[]` without running anything.

## 7. NEW READ OPS (plan steps)

- `{"op":"revisions","asset":"vanguard_base_rig"}` → data.rows = every
  revision: tag, status, errors, note, createdAt, head:bool. Detail says
  e.g. "15 revision(s), head v15 PASS, 1 dead (v1 FAIL)".
- `{"op":"report","round":3}` (round optional = latest) → the round report of
  the plan's own taskGroupId session, same shape as §2 `round.report`,
  including `partial` when reconstructed. Steps ran but report lost = the
  AI can re-fetch by round number without re-running anything.
- inspect gains paging: `{"op":"inspect","assets":[...],"source":true,
  "source_offset":0,"source_limit":12000}` → each row: `source` (the slice),
  `sourceChars` (total), `sourceOffset`, `sourceNext` (next offset or null).
  Default source_limit 12000. Without `source:true` nothing changes.

## 8. BUDGET REVISION STAMP

`GET /api/runbook/ops` carries `budgetRevision`; every budget line in
prompts and the context package now says
`shape budget revision 2026.12.21-5` so a document knows which rule it was
authored under. No endpoint change beyond that.

## 9. What did NOT change

- `/api/runbook/preview` (same shape, plus per-row `ms` absent in preview —
  preview rows carry state/target but ms only exists after a real run).
- `/api/sessions` list/create/round_start/round_finish/status/context/
  context_prompt — unchanged shapes (rounds gain wallMs).
- `real_exports` skip messages now quote the REVISION TAG and its real
  errors (BUG 1), e.g. `vanguard_base_rig v1 (not the head; head is v15):
  This revision does not compile - 4 error(s): …`.
