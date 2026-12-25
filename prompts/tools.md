<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# EVERY JSON YOU CAN SEND — THE MANUAL

- **id**: `tools`  ·  **group**: AUTOMATION & TOOLS  ·  **kind**: manual
- **source**: `studio.prompts.tools_prompt`
- **size**: 2,372 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

DESIGNBRIDGE STUDIO - EVERY JSON YOU CAN SEND

One studio, one rule: if a human can do it with a click, you can do
it with JSON. These are the formats, where each lands, and what it
changes. Every paste is validated first (a preview that changes
nothing) and applied on the operator's click.

1. THE PLAN (the big one) - format strata.plan.v2
   Paste door: RUN A PLAN. Ops: folder, create, compile, slotmap,
   texture_intent, animate, move_folder, anim_lock, rename, move,
   track, blockshape, find (read-only), open, stage, note, scope,
   ask_human, style_lock, settings, world, cleanup, delete.
   A signature rides the whole plan:
   {"signature": {"by": "model name", "chat": "link", "note": "..."}}
   and is stamped onto every asset the plan touches.

2. WORLD OPERATIONS - format db.world.ops.v1
   Paste door: WORLD mode -> PASTE JSON. place / fill / erase /
   paint / clear / asset / unasset, plus size, sun and materials.
   This is the scene builder: Minecraft-style blocks on a big canvas.

3. SLOT MAPPING - format strata.slotmap.v2
   Paste door: BATCH MAPPING. Which colour slot wears which texture,
   for one asset or a whole set.

4. ASSET PICKING - the download/select JSON
   Paste door: PICK BY JSON. select: [names, wildcards, folder:PATH,
   track:KIND] -> a zip or a selection.

5. BULK RENAME - {"map": {"old name": "new name", ...}}
   Paste door: BULK RENAME.

6. THE READ SIDE (GET, no paste needed)
   /api/query?what=assets|tree|asset&name=X|textures|locks|scenes|
   worlds|sources|automation  - ask anything; nothing changes.
   Date filters: &after=2026-12-01&before=2026-12-02&order=newest.

7. SETTINGS AND LOCKS, as plan steps
   {"op": "settings", "set": {"styleLock": "...", "targetSize": "2m",
     "lightCfg": {"sunPower": 1.5, "exposure": 1.2}}}
   {"op": "style_lock", "level": "folder", "path": "village",
     "text": "muted stone, one warm accent..."}
   {"op": "anim_lock", "level": "folder", "path": "mobs",
     "clips": [{"name": "idle", "why": "slow sway"}, ...]}

8. CLEANUP, as a plan step
   {"op": "cleanup", "what": ["blank", "emptyFolders"]}
   blank = assets that never compiled a mesh; emptyFolders = folders
   holding nothing. Both are previewed before anything is deleted.

The compile loop stays text: a document between <<<DESIGN and >>>,
whole source every round, never a patch. Everything else is JSON.
