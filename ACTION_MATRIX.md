# THE ACTION MATRIX — every thing an AI can do to this studio, planned

> "I NEED YOU TO PLAN OUT WHAT OTHER POSSIBLE ACTIONS THE AI MIGHT NEED
> AND NOT JUST THE ONES THAT I MENTIONED SO THAT I DONT NEED TO MENTION
> EACH AND EVERY POSSIBLE COMBINATION."

This is the plan the operator asked for: every action surface in the
studio, laid out as a matrix, so no future request has to enumerate a
combination that was already covered.

**(2026.12.6-3) THIS MATRIX IS ALSO A SCREEN NOW.** Ctrl+K → THE ACTION
MATRIX (`ui/js/87-action-matrix.js`) renders the four panels below for
the OPERATOR — generation, configuration, plan ops, and THE DOORS with
real COPY buttons where the server builds the prompt. This document
stays the full truth the screen is generated from; when a new surface
lands, update BOTH. Three rule-shaped takeaways:

1. **Any CONFIGURABLE thing can be set at any SCOPE** (studio / folder /
   project / asset, innermost wins) or **on any SET of things** (one
   asset, the selection, a folder, everything).
2. **Any authorable thing can be authored one-at-a-time, for a selection,
   or for a folder**, with the same grammar in every case.
3. **Every AI-facing door sends the same grammar** — one prompt builder
   (`designbridge.prompt_for`) feeds the BUILD tab, the batch rounds, the
   AUTO track and the role briefings, so capability never depends on how
   the prompt was reached.

---

## 1. GENERATION — authoring and revising assets

| Action | One asset | Selection | Folder / batch | Grammar door |
| --- | --- | --- | --- | --- |
| Create a MODEL (bones, boxes, shaped prims, sockets) | BUILD tab | batch-create dialog | bulk list / batch prompt | model grammar |
| Create a PROP (swept solids) | BUILD tab | batch | batch prompt | prop grammar (`design`) |
| Create a TEXTURE (layers + material map) | BUILD tab | batch | batch prompt | texture grammar |
| Create a STRUCTURE (the Core 12 forms) | BUILD tab | batch | batch prompt | structure grammar |
| Create FLORA | BUILD tab | batch | batch prompt | flora grammar |
| Create a SOUND BANK (SFX by synthesis) | BUILD tab | batch | batch prompt | `soundbank` grammar |
| Create a VFX BANK (particle effects by recipe) | BUILD tab | batch | batch prompt | `vfxbank` grammar (2026.12.6-2) |
| Revise / edit a document | BUILD tab | CUSTOM EDIT round | batch custom edit | the track's own grammar |
| Fix broken documents | FIX button | FIX THE ERRORS | Fix all in folder | grammar + report |
| Restyle (apply art direction) | lock + edit | RESTYLE round | folder round | style lock |
| Resize geometry (factor / fit height) | size dialog | resize | plan op `resize` | — |
| Animate (clips + events + fx + sfx) | ANIMATE round | ANIMATE / ADD MISSING ANIMATIONS | animate folder round | clips grammar + anim lock |
| Add missing animations | per rig | ADD MISSING ANIMATIONS | folder right-click | judged against the lock |
| Random / template generation | brief | batch | folder destination | prompt carries folder lock/anim lock |

## 2. CONFIGURATION — the customize matrix

Every cell of this matrix is reachable through ONE JSON
(`strata.customize.v1`, the BATCH CUSTOMIZE door), one plan op
(`customize`), and the underlying individual doors.

| Setting | Studio | Folder | Project | Asset | Selection | Batch JSON |
| --- | --- | --- | --- | --- | --- | --- |
| Art-direction lock text + palette | ✓ | ✓ | ✓ | — (folder-level by design) | via folder | `style` |
| Shape budget (complexity/detail/symmetry/proportions) | ✓ | ✓ | ✓ | ✓ (popup) | via scope | `style` |
| Required animation clips + descriptions | ✓ | ✓ | ✓ | ✓ own requirement (2026.12.6-2) | ✓ per asset | `animation` |
| Colour → texture bindings | ✓ | ✓ | ✓ | ✓ own | ✓ | `textures` |
| Block-shape mode | ✓ | ✓ | ✓ | ✓ | ✓ | `blockshape` |
| Model geometry — BOXES ONLY ⇄ any (2026.12.6-4) | ✓ | ✓ | ✓ | — | — | `modelGeometry` |
| Target voxel size | ✓ | ✓ | ✓ | ✓ | ✓ | `target_size` |
| Which file each track exports | ✓ | ✓ | ✓ | ✓ (inherits) | via scope | `export_formats` |
| The track itself | — | — | — | ✓ | ✓ | `track` |
| Which folder it lives in | — | — | — | ✓ | ✓ | `folder` |
| Its name | — | — | — | ✓ | ✓ | `rename` |

Scope ladder everywhere: **asset > folder > project > studio**, and the
per-asset animation requirement beats the folder's (the one genuinely new
per-asset slot; anything else the asset does not set falls through).

**MODEL GEOMETRY (2026.12.6-4, rule strata.geometry.v1):** every STRATA
model is BOXES ONLY — cyl, sphere, dome, cone, pyramid, wedge, hexagon,
ngon, prism and tube are refused at every authoring door (the paste door,
the plan compile step, intake, batch and AUTO), with the offending lines
named and the stepped-box-profile fix stated. Curves are stepped box
profiles. The compiler KEEPS its primitive capability; `modelGeometry:
"any"` at a studio/folder/project scope is the explicit opening for a
genuinely non-STRATA workflow. Re-filing doors (restore, resize,
undo/redo replay, part edits, animation merges) are never gated, so
legacy revisions keep working.

## 3. LIBRARY & DATA — the plan-op matrix (what an automation plan can do)

Read: `context` (the strata.context.v1 package, 2026.12.6-4), `find`,
`query`, `inspect`, `size`, `lint`, `validate`, `errors`, `snapshot`,
`world.validate`.
Write: `create`, `compile`, `animate`, `slotmap`, `scope`, `customize`,
`texture_intent`, `blockshape`, `track`, `rename`, `move`, `move_folder`,
`copy`, `delete`, `resize`, `folder`.
Flow: `stage`, `open`, `note`, `ask_human` (the STOP for the operator),
`relay` (an outside-AI turn), `prompt` / `role` / `restyle` (the studio
builds the prompt).

Every write op has a preview row and runs through the same storage method
the matching UI door uses — there is exactly one write path per surface.

## 4. COMBINATIONS THE MATRIX ANSWERS BY CONSTRUCTION

- "set up a folder for a batch I'm about to generate" → customize JSON on
  the folder (lock + palette + anim lock + bindings + export formats),
  then the batch prompt — the folder's settings ride every generation.
- "these five specific models need this exact clip set" → customize JSON
  on the selection, `animation` section.
- "reorganise the library" → plan: `find` → `folder` → `move`/`rename`.
- "one AI sets up everything for a new zone" → plan: `customize` +
  `create` + `compile` steps, previewed before any write.
- "make it look different but keep everything working" → restyle round
  (the lock changes; the documents are re-authored against it).

## 5. DELIBERATELY NOT AVAILABLE (and why)

- **No silent writes**: every batch/plan/configure path previews first;
  refused sections are named, never dropped.
- **No per-asset art-direction lock**: art direction is shared on purpose
  (folder scope); per-asset overrides go through the shape budget + the
  region palettes instead.
- **No invented names**: prompts carry the real assets, textures, folders
  and colours; unknown names are refused in the preview.
- **No second write path**: every door applies through the same storage
  method as its individual setting.

## 6. THE DOORS (where an AI meets this matrix)

| Door | What it carries |
| --- | --- |
| THE CONTEXT PACKAGE (`{"op":"context"}` / the AI LOOP's COPY button) | the studio's own strata.context.v1: live build, geometry policy, classification table, the scope's assets/folders/textures, every resolved lock — the FIRST message of a task (2026.12.6-4) |
| THE AUDIT PLAN (the AI LOOP / the action matrix) | the read-only first plan: query tree/catalog/unfiled/textures, errors, validate — its report grounds the next plan (2026.12.6-4) |
| BUILD tab (single round) | the track's full grammar + current source/report + locks + scope settings |
| Batch / bulk rounds | same grammars, one per distinct track, once |
| BATCH MAPPING | slotmap JSON builder + prompt |
| BATCH CUSTOMIZE | the strata.customize.v1 prompt + preview + apply |
| PLAN PROTOCOL (`/api/runbook/prompt`) | every op, the real library, sectioned |
| ROLE BRIEFING (`/api/role/prompt`) | the whole-manual briefing + the op list |
| THE ANIMATE ROUND | clips grammar + the target's resolved animation lock |

One grammar, one truth, every door (2026.12.6-2); one geometry rule, every
door (2026.12.6-4).
