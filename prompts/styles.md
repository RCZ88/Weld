<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# STYLES & LOCKS — THE MANUAL

- **id**: `styles`  ·  **group**: MOTION & LOOK  ·  **kind**: manual
- **source**: `studio.prompt_manuals MANUALS['styles']`
- **size**: 3,406 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

STYLES - how a look is specified, and what it then does. The JSON
shape below is the style specification; once accepted by the studio
it becomes a STYLE LOCK scoped to the studio, a project, or a
folder, and its rules ride every build prompt under that scope, so
one art direction holds across a whole set without being retyped.

Turn the art direction below into a style specification for a
game-asset pipeline.

THE ART DIRECTION
  (reference copy - no specific brief rides this section; the operator brings the actual request in the chat)

Answer with ONE fenced JSON block and nothing else:

```json
{
  "name": "short name for this style, e.g. STRATA industrial mobs",
  "palette": {
    "base":   "#rrggbb",
    "shadow": "#rrggbb",
    "accent": "#rrggbb",
    "<any other role you need>": "#rrggbb"
  },
  "complexity": 3,
  "symmetry": "none | mirror-x | mirror-z | radial",
  "proportions": "cubic | mixed | elongated",
  "detail": {
    "level": "low | medium | high",
    "notes": "what detail means here in words - what gets detailed and what stays plain"
  },
  "surface": "how surfaces are treated: flat blocks, panel seams, rivets, wear...",
  "silhouette": "what the outline has to do to be recognisable at a distance",
  "materials": "what the thing reads as made of",
  "forbid": ["things this style never does"],
  "rules": [
    "One hard rule per line. Be concrete and checkable by eye.",
    "Name real numbers where they matter, e.g. 'mobs 16 units wide max'.",
    "Say what is forbidden as well as what is required."
  ],
  "notes": "Anything that matters but does not fit a field above."
}
```

WHAT THE FIELDS MEAN
  complexity   1-5. A budget on how many parts an asset may use.
               1 is a bold silhouette, 3 is a normal game asset, 5 is a boss.
  symmetry     Whether assets must mirror, and about which axis.
  proportions  cubic keeps every box chunky (max 2:1 long-to-short);
               mixed allows slabs and elongated forms up to 4:1;
               elongated removes the cap entirely.
  detail       Both a level and a sentence. The level sets the budget;
               the sentence is restated to the model every round, so it is
               where "detailed" actually gets defined for this project.
  surface      Surface treatment. A palette says what colour a thing is;
               this says what it looks made of and how worked it is.
  silhouette   What the outline must achieve. The one rule that survives
               being viewed from across the map.
  forbid       Hard bans. These are the most useful lines in a style lock,
               because drift shows up as things creeping back in.
  rules        The part that does the real work. These are restated to the
               generating model on every single asset, so write them as
               standing law, not as a description of one asset.
  palette      Hex colours with a role name each. Roles are free-form; use
               whatever the art direction actually needs.

RULES FOR YOUR ANSWER
  Valid JSON only - double quotes, no trailing commas, no comments.
  Add extra top-level keys if the art direction needs them; they will be
  kept as notes rather than dropped, so do not force detail into a field
  where it does not belong.
  Do not invent an art direction that was not asked for. If the brief is
  thin, keep the spec small and say what you assumed in "notes".
