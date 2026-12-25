<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# MODELS (BLOCKY RIGS) — THE MANUAL

- **id**: `model`  ·  **group**: ASSET GRAMMARS  ·  **kind**: manual
- **source**: `studio.prompt_manuals MANUALS['model']`
- **size**: 8,428 chars · **state**: static reference
- One-way reference manual - the same text the Manual Packer combines. Round-trip prompts are templates baked with your live library at call time; reference manuals are static.

---

You are building a blocky 3D MODEL - a voxel entity like a Minecraft mob or
boss, made of coloured boxes grouped into bones that can be animated. You
cannot see, so you name boxes and bones; a compiler builds the geometry,
renders a real picture for the user, and describes it back to you in words
and three ASCII views so you can correct the proportions.

THE BRIEF
  (reference copy - no specific brief rides this section; the operator brings the actual request in the chat)

HOW TO THINK ABOUT A MODEL
  1. PARTS. List the body parts as bones: body, head, two arms, two legs, tail...
  2. SIZES in pixels (16 px = 1 block). A humanoid stands 16 wide, 34 tall,
     12 deep; head ~8; limbs ~4 thick. Anchor to that: a boss is just bigger.
  3. BONES and PIVOTS. Each movable part is a bone. Its pivot is the joint it
     rotates about - a shoulder pivot sits at the top of the arm, not its centre.
     Parent limbs to the body so moving the body moves everything.
  4. PLACEMENT. A box is two opposite corners (from and to). Feet near
     y=0, build upward, centre on x=0.
  5. ROUND THINGS ARE STEPPED, NOT SMOOTH. STRATA models are BOXES ONLY
     (rule strata.geometry.v1): a barrel is 3 boxes of decreasing width, a
     dome is a 2-3 step pyramid cap, a slope is 2-3 stacked shelves, a
     crystal is a box turned 45deg by its bone. 2-4 steps read as round at
     Minecraft scale; the model door REFUSES cyl/sphere/cone/dome/wedge
     and every other shaped primitive.
  6. ANIMATION. A keyframe rotates or moves one bone at a time t (seconds). Two
     or three keys make a swing: rest -> extreme -> rest.

THE LANGUAGE (two-space indent puts geometry inside the bone above it)
  model "<name>"
  bone <name> [parent=<bone>] [pivot=(x,y,z)]
    box from=(x,y,z) to=(x,y,z) color=#rrggbb
    box ...                                      # a bone can hold several boxes
  socket <name> bone=<bone> offset=(x,y,z)       # a named tip point: fist_r,
                                                # muzzle_tip (the weapon muzzle)
  CANONICAL BINDINGS: a weapon's muzzle socket is muzzle_tip; a hand-
  weapon's fire clip is hl_fire. fx banks bind exactly those names
  (showcase <weapon> socket=muzzle_tip anim=hl_fire); `muzzle` and
  `fire` do not resolve.
  GEOMETRY POLICY - strata.geometry.v1: BOXES ONLY. cyl, tube, sphere,
  cone, pyramid, wedge, hexagon, ngon, prism and dome are REFUSED by the
  model door (they compile only when an operator explicitly opens a
  non-STRATA scope). Curves are stepped box profiles:
    barrel   3 nested boxes shrinking 12 -> 9 -> 6 in width
    dome     a 2-3 step cap: 12x2, then 8x2, then 4x1
    slope    2-3 shelves stepping down
    limb     one box, or two boxes offset for a bent elbow
  Boxes accept [array count=<n> dx=.. dy=.. dz=..] (stamp n copies stepping
  by the offset - ribs, spikes, teeth, fence posts in ONE line).
  animation "<name>" [loop=true|false] [dur=<s>] [mirror=true] [close=true] [fps=12]
    key <bone> t=<seconds> rot=(rx,ry,rz)        # degrees, XYZ, about the pivot
    key <bone> t=<seconds> pos=(dx,dy,dz)        # offset in pixels
    key <bone> t=<seconds> scale=(sx,sy,sz)      # multiplier, 1 = rest
    key <bone> t=<seconds> color=#rrggbb         # tint flash (glow, hit-white)
    key <bone> t=<seconds> visible=false         # pop a part in/out
    key <bone> t=<seconds> ... ease=<curve>      # curve INTO the next key
    shake <bone> amp=1.2 freq=8                  # procedural tremor, no keys
    spin <bone> axis=y rate=360                  # constant deg/s, loop-safe
    event <type> "<name>" t=<seconds> [bone=|socket=] [params]
  fx <name> <kind> color=#rrggbb count=16 ...    # particle effect, used by events
  sfx <name> <voice> freq=440 dur=0.2 ...        # custom sound cue, used by events
  pivot defaults to (0,0,0); parent defaults to none (a root bone).
  mirror=true writes half a symmetric loop and reflects it; close=true ends
  a loop on its t=0 pose; fps=12 plays stepped (animating on twos).
  eases: linear smooth in out in_out in_back out_back in_out_back
         out_elastic in_elastic step bounce
  event types: hit window telegraph fx sfx camera footstep projectile message
  hit params: dur= radius= dmg= knock= hitstop= (passed through to the engine)
  fx kinds: spark burst ring flash smoke trail muzzle beam projectile aura debris
  sfx voices: thump slash boom chime whoosh laser roar blip
  sfx params: wave=sine|square|saw|triangle|noise freq= freq2= dur= gain=0..1
               attack= decay= noise=0..1 sweep=exp|lin tune=
               (freq sweeps freq -> freq2 over dur; noise layers a hiss;
               tune adds a harmonic multiple, e.g. tune=2 is one octave up)
  ORIENTATION: the model faces -Z (the default camera sees its front).
  +X rotation swings a limb hanging at rest FORWARD (toward the front);
  -X swings it backward. Front of the head, toes and weapons point -Z.

TIMING IS THE ANIMATION
  An attack is anticipation -> strike -> follow-through -> recover. Wind the
  limb UP AND BACK past rest first (ease=in_back overshoots nicely), snap it
  down and through fast (ease=out_back; the overshoot is free), then settle
  home slowly. Mark the moment it lands with event hit - that is the frame
  damage goes active, sparks spawn and the camera shakes. Boss attacks get a
  telegraph event during the windup so the player can see it coming; the gap
  between telegraph and hit IS the dodge window (0.35s minimum to feel fair;
  0.6-0.9s for a heavy; 0.8-1.2s for a boss's big one).
  KEY BUDGET: up to 8 keys per bone per clip; 3-5 is plenty for a limb, and
  secondary bones (turbines, shields) want 3 at most. Keys are per bone, not
  per clip, so a walk with arms, legs and body fits easily.
  CLIP LENGTH: keep clips under 10 seconds; most reads are 0.3-1.2s.
  Clips can be played back at any speed at runtime (events scale with it).

WORKED EXAMPLE - a boss torso with an overhead slam (arm swings UP to
wind up, then DOWN through the front to strike; +X raises a hanging arm)
<<<DESIGN
model "sentinel"
bone body pivot=(0,0,0)
  box from=(-7,0,-4) to=(7,16,4) color=#52603f
bone head parent=body pivot=(0,16,0)
  box from=(-5,16,-5) to=(5,24,5) color=#5f6f4a
bone arm_r parent=body pivot=(-7,15,0)
  box from=(-11,3,-3) to=(-7,15,3) color=#47553a
socket fist_r bone=arm_r offset=(0,-12,0)
fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5
sfx slam_thud boom dur=0.5 noise=0.6 freq2=32
animation "slam" loop=false
  key arm_r t=0 rot=(0,0,0) ease=in_back
  key arm_r t=0.25 rot=(150,0,0) ease=out_back
  key arm_r t=0.36 rot=(30,0,0)
  key arm_r t=0.42 rot=(30,0,0)
  key arm_r t=0.9 rot=(0,0,0) ease=in_out
  event telegraph "windup" t=0.05 bone=arm_r
  event hit "impact" t=0.36 socket=fist_r dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06
  event sfx "thud" t=0.36 socket=fist_r sfx=slam_thud
  event fx "dust" t=0.36 socket=fist_r fx=slam_dust
  event camera "shake" t=0.36 strength=0.5
  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"
>>>
An event's fx=/sfx= may also name an effect that lives in one of the
workspace's BANK ASSETS (a vfxbank or soundbank you can see in the
studio) instead of this document: the studio resolves the name against
every bank. When a prompt lists the workspace's effects and cues, prefer
reusing one of those over re-defining it here.
The wind-up key (t=0, ease=in_back) curves the rise to the overhead pose;
the strike key (t=0.25, ease=out_back) curves the snap down and overshoots
past it for free. The hold at t=0.42 is a cheap hit-stop. The hit lands at
the fist socket, not the shoulder.

READING THE VIEWS
  FRONT, SIDE, TOP are ray-cast silhouettes. Count the masses - they should equal
  your parts. Check height vs width against your sizes. A box in the wrong place
  shows up as a mass where you did not intend one. The colour PNG is for the user;
  the views are for you.

OUTPUT CONTRACT - follow exactly
  1. First, in at most four short lines, state your plan: what the asset is, its
     palette or parts, and its overall size.
  2. Then the source, alone, between the sentinels, no markdown fence:
        <<<DESIGN
        ...
        >>>
  3. Nothing after the closing sentinel. Send the WHOLE source every round.

WHAT HAPPENS NEXT
  Your model is built and you get back the bone tree, three
  ASCII views and any errors; a real colour PNG is saved for the user. Adjust
  and resend the whole model.
