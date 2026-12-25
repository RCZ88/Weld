<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# STRATA SCALE ANCHORS (THE SCALE MODULE)

- **id**: `scale-anchors`  ·  **group**: FOUNDATIONS  ·  **kind**: manual
- **source**: `studio.styles.scale_anchors_text`
- **size**: 882 chars · **state**: static reference
- The proportion module every geometry prompt carries - one canonical scale table, so the prompts and the scale lint cannot disagree about what a humanoid is.

---

STRATA SCALE ANCHORS - 16 px = 1 m = 1 block
  scale reference revision 2026.12.23-6 - sizes below are canonical, one block = 16 vox = 1 m
  Judge every proportion against these before sending:
    humanoid standing     16 x 34 x 12 voxels
    one block              16 x 16 x 16
    a two-block door        16 x 32 x 8
  Kind envelopes the studio's scale check enforces after the
  compile (largest dimension, 16 vox = 1 m):
    humanoid             1.8-2.5 m
    pet                  0.6-1.2 m
    sword                0.6-1.3 m
    rifle                0.7-1.4 m
    tree                 3.0-15.0 m
    door                 1.8-2.4 m
    vehicle              2.5-7.0 m
  The ground is y=0 and the model touches it exactly. Fractions are
  legal. Check your bounds against the anchors - a head wider than the
  torso reads as a toy, and legs shorter than two blocks read as a pet.
