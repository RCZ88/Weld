<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# WRITING ASSET BRIEFS

- **id**: `briefs`  ·  **group**: FOUNDATIONS  ·  **kind**: manual
- **source**: `studio.guides BRIEF_GUIDE`
- **size**: 4,784 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

HOW TO WRITE ASSET BRIEFS FOR THIS PIPELINE

WHAT A BRIEF IS
  A brief is one paragraph of plain English describing ONE asset. It is not
  the design document and it is not geometry. It becomes the request line of
  a prompt that the Studio builds later, with the grammar, the palette, the
  shape budget and the output contract attached automatically.

  So in a brief you never write: grammar, `box`, `bone`, coordinates,
  vertices, code, JSON, or file formats. You write intent.

THE SHAPE OF ONE BRIEF
  <snake_case_name>: <one paragraph>. Animations: <clip>, <clip>, <clip>.

  Example:
    slag_hound: compact barrel-chested quadruped furnace hound, about 1.1m
    tall, heavy soot-basalt plating over a darker underbelly. Wide bull neck
    with overlapping angled collar plates, two dorsal louver vents leaking
    recessed heat glow, hinged vertical-barred jaw facing +Z that opens on a
    glowing inner throat, piston-braced legs with brass hydraulic rods and
    broad clamped iron paws. Animations: idle, run, bite_charge, hit, death.

  The leading `name:` sets the asset name. Without it the asset is named
  after the first document that compiles. Use snake_case: it becomes a
  filename and an id.

WHAT TO PUT IN, IN ROUGHLY THIS ORDER
  1. SILHOUETTE FIRST. The overall read at a glance - "compact barrel-chested
     quadruped", "tall gaunt asymmetric biped". This matters more than detail:
     an asset is recognised by its outline before anything else.
  2. SCALE. Give one real number - "about 2.2m tall", "roughly 11 blocks
     wide". One is enough; the rest is inferred from it.
  3. MASSES AND HOW THEY JOIN. Name the parts and say where they attach:
     "reverse-joint hind legs", "left arm hangs longer as a segmented whip".
     For anything that will animate, say which joint a part turns about -
     that becomes its pivot, and a wrong pivot makes a limb swing through
     the body.
  4. MATERIALS BY PALETTE NAME. Use the names from the active region palette
     (`shadow`, `oxidized_copper`, `emissive_thermal`). Do not invent colour
     names and do not write hex in a brief - the palette table is attached to
     the prompt automatically and the names are resolved there.
  5. THE ONE READABLE DETAIL. One feature that makes it identifiable: a
     recessed optic slit, a rear radiator drum behind grate bars, a cracked
     ceramic shoulder. One, not six.
  6. FACING. Say which way is forward (`+Z` is forward in this pipeline) when
     the asset has a front.
  7. ANIMATIONS, LAST, ON ITS OWN SENTENCE. Write exactly:
         Animations: idle, run, lunge_attack, hit, death.
     The Studio reads that line and pre-fills the clip list, so the names
     must be snake_case and comma-separated. Leave the line out entirely for
     anything that does not move.

WHAT TO LEAVE OUT
  - Lore, mood and backstory. "Haunted by the old war" compiles to nothing.
    Describe what is VISIBLE.
  - Counts you do not mean literally. "Dozens of pipes" becomes a shape
    budget violation; say "three ribbed bands" if that is what you want.
  - Hex colours, coordinates, and any syntax. Those belong to the document,
    not the brief.
  - Two assets in one brief. One brief, one asset. A turret and its base are
    one asset; a turret and a wall are two.

GAMEPLAY-READABLE DESIGN
  If the asset is a threat, say what the player is meant to read. A weak point
  belongs in the brief - "exposed radiator drum strapped across the upper back
  behind grate bars, glowing hot, so the flank is the punish target" - because
  it changes the geometry. Silhouette distinctions between two enemies in the
  same region are worth stating explicitly.

BUDGET AWARENESS
  Each asset is built under a shape budget set by its complexity level, and
  the budget is enforced by the compiler. At the default (3) a model gets
  about 48 boxes total and 7 per bone, and animation is capped at 5 clips of
  5 keys. Write a brief that fits that: "offset carapace plates" is buildable,
  "individually modelled scales" is not.

SEVERAL AT ONCE
  Write one brief per line, no blank lines between, no bullets or dashes:

    moss_stalker: low predatory quadruped... Animations: idle, run, hit.
    gloom_lurker: tall gaunt biped... Animations: idle, walk, slash_attack.
    camp_sentry_turret: grounded three-legged tripod... Animations: idle_scan.

  That block goes straight into CREATE with "A DESCRIPTION" and "BATCH"
  selected, and becomes one asset per line.

IF YOU ALREADY HAVE THE DOCUMENTS
  Briefs are only needed when the design document does not exist yet. If you
  have already written the documents, hand those over instead and say so -
  they go into CREATE with "THE OUTPUT ALREADY" selected, and are compiled on
  arrival with no prompt round trip.
