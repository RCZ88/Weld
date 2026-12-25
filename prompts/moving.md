<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# MOVING, CUT & COPY — THE MANUAL

- **id**: `moving`  ·  **group**: AUTOMATION & TOOLS  ·  **kind**: manual
- **source**: `studio.prompt_manuals MANUALS['moving']`
- **size**: 3,446 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

MOVING, CUT & COPY - how items move around this studio

Assets live in folders (paths like village/watch). Moving an item, a set
of items, or a whole folder of items is one of three things: the
keyboard (a human), the JSON endpoints (an agent with HTTP), or the plan
ops (an AI's answer, applied by the RUN A PLAN door). All three hit the
same storage, and every one of them is undoable.

THE KEYBOARD (what the operator's hands do)
  Ctrl+C   copy the selected asset(s) - or the open asset, if none are
           selected. Ctrl+V pastes a DUPLICATE into the folder you last
           clicked (the one with the green ring), or the active
           project's root.
  Ctrl+X   cut the same things. Ctrl+V then MOVES them into the
           last-clicked folder. Cut + paste = MOVE; copy + paste = COPY.
           That distinction is the whole feature: cut is how items are
           relocated without duplicating.
  Folders  a whole folder can be copied or cut from its context menu
           (right-click the folder). Pasting a cut folder asks for the
           destination path and moves everything under it there.
  Ctrl+Z   undoes any of it (the journal keeps 50 entries; a delete is
           undoable too - nothing is destroyed). Ctrl+Y or Ctrl+Shift+Z
           redoes.

THE JSON (for an agent that can reach the server)
  Move asset(s) into a folder - the paste of a cut:
    POST /api/assets/move
    {"ids": ["<asset id>", "..."], "folder": "village/watch"}
    -> {"ok": true, "movedCount": N}
    One Ctrl+Z puts the whole move back; every old folder is remembered.
  Copy (duplicate) asset(s) into a folder - the paste of a copy:
    POST /api/assets/copy
    {"ids": ["<asset id>", "..."], "folder": "village/watch"}
    -> {"ok": true, "pastedIds": [...], "projects": {...}}
    Every copy is a NEW asset with its own history, named <name>_2,
    <name>_3, ... The originals are never touched.
  Move or rename a whole folder - everything under it follows, keeping
  its sub-path:
    POST /api/folders/move
    {"from": "village/old", "to": "village/watch"}
    -> {"ok": true, "movedCount": N}
    A folder cannot move inside itself (village -> village/x is refused).

THE PLAN OPS (inside a strata.plan.v2 document - how an AI moves things
without HTTP access; the operator pastes the plan into RUN A PLAN and
every step is previewed before it applies)
  {"op": "folder", "path": "village/watch"}
       make the folder first (parents included) so later steps can file
       into it.
  {"op": "move", "assets": ["watchtower", "..."], "folder": "village/watch"}
       file assets into a folder. assets are real names or ids; the
       folder must already exist - put the folder step above it.
  {"op": "copy", "assets": ["watchtower"], "folder": "era2", "suffix": "_v2"}
       duplicate assets; suffix is optional (default _2, _3, ...).
  {"op": "move_folder", "from": "village/old", "to": "village/watch"}
       every asset under it moves with it, keeping its sub-path.
  {"op": "rename", "map": {"old name": "new name"}}
       bulk rename, same preview-then-apply rule.

WHEN AN AI IS ASKED TO MOVE THINGS
  Answer with the plan ops above, or with plain words naming REAL asset
  names and REAL folder paths - never invented names. If the names are
  not in front of you, ask for the library page
  (GET /api/query?what=assets&limit=100&offset=0) instead of guessing:
  a name that does not exist selects nothing.
