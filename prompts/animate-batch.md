<!-- GENERATED FILE - tools/export_prompt_files.py, build 2026.12.25-10. -->
<!-- The in-app PROMPT LIBRARY is the live truth. Edit the builders in studio/,
     never this file; then re-run the tool (its --check gate fails any stale copy). -->

# BATCH ANIMATE (MANY RIGS, ONE ASK)

- **id**: `animate-batch`  ·  **group**: MOTION & LOOK  ·  **kind**: per-asset
- **source**: `studio.storage.meta animation_brief_batch`
- **size**: 7,328 chars · **state**: live-baked
- Baked against the open rig's real bones and its folder's animation lock.
- Baked against the sample workspace's seeded demo asset - in the app this bakes against YOUR open asset.

---

Write keyframe animation for 1 existing rig(s), in one answer.

Return ONLY `animation` blocks (plus optional `fx` and `socket` lines),
grouped per asset. Before each group, write a line exactly like
    @asset <asset name>
so the studio can file each group under the right rig. Do NOT repeat
any model, bone or box - the geometry is approved and will be reused.

SYNTAX
  animation "<name>" [loop=true|false] [dur=<s>] [mirror=true] [close=true] [fps=12]
    key <bone> t=<seconds> rot=(rx,ry,rz)     # degrees, XYZ, about the pivot
    key <bone> t=<seconds> pos=(dx,dy,dz)     # offset in pixels
    key <bone> t=<seconds> scale=(sx,sy,sz)   # multiplier, 1 = rest
    key <bone> t=<seconds> color=#rrggbb      # tint flash (charge glow, hit-white)
    key <bone> t=<seconds> visible=false      # pop a part in/out (shields)
    key <bone> t=<seconds> ... ease=<curve>   # curve INTO the next key
    shake <bone> amp=1.2 freq=8               # procedural tremor, no keys
    spin <bone> axis=y rate=360               # constant deg/s, loop-safe
    event <type> "<name>" t=<seconds> [bone=|socket=] [params]
  socket <name> bone=<bone> offset=(x,y,z)    # a tip point: fist, muzzle
  fx <name> <kind> [color=] [count=] [size=] [life=] [speed=]

EASES  linear smooth in out in_out in_back out_back in_out_back out_elastic in_elastic step bounce
  The ease on a key shapes THE SEGMENT IT STARTS (the move to the NEXT
  key). Put in_back on the rest key to curve the wind-up; put out_back
  on the wind-up key to snap the strike with free overshoot; step holds
  then snaps (animating on twos).

ORIENTATION - the model faces -Z; the camera sees its front.
  +X rotation swings a limb hanging at rest FORWARD (toward -Z).
  -X swings it backward. Toes, face and weapon tips point -Z.

KEY BUDGET - up to 8 keys PER BONE PER CLIP. 3-5 is plenty for a limb;
  secondary bones (turbines, shields) want 3. Keys are per bone, not per
  clip, so a walk with arms, legs and body fits easily. Clips under 10s.

DURATION CALIBRATION - when the operator asks to make an animation or a
  timeline SHORTER, scale its duration to about HALF (0.5x); LONGER means
  about DOUBLE (2x). Never collapse a clip to near-zero: every beat still
  needs its frames (a hit wind-up keeps >= 0.2s, a full attack keeps
  >= 0.4s). Rescale the key t= values proportionally so the motion reads
  the same, just faster.

EVENTS - the combat layer. A marker that fires the moment it names:
  hit        damage goes active        event hit "impact" t=0.36 socket=fist_r \
             dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06
             (dur = active time; hitstop freezes the attacker a beat -
              the biggest feel booster there is. Extra params pass through.)
  telegraph  the wind-up tell          event telegraph "windup" t=0.05 bone=arm_r
  window     cancel / invuln window    event window "cancel" t=0.55
  fx         spawn an effect           event fx "sparks" t=0.36 socket=fist_r fx=hit_spark
  sfx        sound cue                 event sfx "whoosh" t=0.2 sfx="sfx_swing_heavy"
  camera     camera shake              event camera "shake_s" t=0.36 strength=0.4
  footstep   foot lands                event footstep "step" t=0.25 bone=leg_l
             (name the LEG - leg_l / leg_r. There are no foot bones.)
  projectile spawn a shot              event projectile "fire" t=0.4 socket=muzzle dir=(0,0,-1)
  message    free-form note            event message "aim" t=0.1 text="locks on"

SOCKETS: hits and fx spawn at the bone pivot by default - a shoulder,
  which looks wrong. Declare socket fist_r bone=arm_r offset=(0,-12,0)
  once, then fire at socket=fist_r so the spark lands at the fist.
  A one-off nudge: offset=(x,y,z) directly on the event.

FX KINDS  spark burst ring flash smoke trail muzzle beam projectile aura debris
  Each kind has sane defaults; colour/size/count tune it. An fx line
  redefines an existing fx of the same name. Fire one with an event.
  Layer three small effects on every big hit, not one big one: a flash
  (0.05-0.08s), a spark/burst (0.2s, 8-14 particles), a ground ring or
  debris (0.4-0.5s). Pick ONE telegraph colour and ONE hit colour and
  keep the code consistent across every enemy.

TIMING (seconds - tune in playtest, these are the rules of thumb)
  Small fast enemy   windup 0.30-0.45  strike 0.08  recover 0.4
  Pack enemy         windup 0.25-0.40  strike 0.08  recover 0.3
  Heavy              windup 0.60-0.90  strike 0.10  recover 0.8-1.2
  Boss big attack    windup 0.80-1.20  strike 0.10-0.15  recover 0.7-1.0
  A telegraph under ~0.35s reads unfair unless the enemy is small and fast.
  Long recovery after a big attack is what makes a fight fair and fun.
  Player: light attack startup 0.08-0.13; dodge total 0.4-0.5 with the
  invuln window in the middle (mark it with a window event).

WALK CYCLES WITHOUT FOOT SLIDE (rigid legs, no IK)
  The planted foot only stays planted if swing matches move speed:
    speed ~ 4 * L * sin(a) / T      L = hip height (leg pivot y),
                                    a = swing angle, T = cycle time
  Example: L=21px, a=25deg, T=1.2s -> ~1.85 m/s. Match it or it slides.
  3-5 key walk: contact A, passing, contact B (t=T/2), passing, home.
  Arms opposite legs; head counter-rotates a few degrees; a body bob
  (lowest at contact) hides the rigid-foot lift. footstep on leg_l/leg_r.

CLIP SET - a fight feels stiff with only idle/walk/attack. Each enemy
  also wants: hit_react (light flinch), stagger (heavy, opens the
  weakpoint), death, spawn/emerge, and a telegraph_only feint for
  bosses. Give each enemy a motion personality in the poses: the
  stalker low and twitchy, the warden slow and heavy.

THE RIGS - these bone names are the only legal targets:

@asset stalker_mob
  torso            pivot=(0,0,0)  (root)
  head             pivot=(0,24,0)  parent=torso
  left_arm         pivot=(-4,23,0)  parent=torso
  right_arm        pivot=(4,23,0)  parent=torso
  left_leg         pivot=(-2,10,0)  parent=torso
  right_leg        pivot=(2,10,0)  parent=torso
  CLIPS WANTED: idle, walk, attack, hit, death
  already has (do NOT resend): lunge

HOW TO ANSWER
  @asset <name>
  animation "clip" ...
  ...its keys and events...
  @asset <next name>
  ...
  Every clip of every rig, one answer, nothing else.

WORKED EXAMPLE - an overhead slam, combat-complete. The ease sits on
the key that STARTS the segment it curves: in_back on t=0 curves the
rise to the wind-up; out_back on t=0.25 snaps the strike and
overshoots past it for free; the t=0.42 hold is a cheap hit-stop.
fx slam_dust ring color=#d8c9a3 size=3 count=22 life=0.5
animation "slam" loop=false
  key arm_r t=0 rot=(0,0,0) ease=in_back
  key arm_r t=0.25 rot=(150,0,0) ease=out_back
  key arm_r t=0.36 rot=(30,0,0)
  key arm_r t=0.42 rot=(30,0,0)
  key arm_r t=0.9 rot=(0,0,0) ease=in_out
  event telegraph "windup" t=0.05 bone=arm_r
  event hit "impact" t=0.36 socket=fist_r dur=0.1 radius=2.5 dmg=12 knock=8 hitstop=0.06
  event fx "dust" t=0.36 socket=fist_r fx=slam_dust
  event camera "shake" t=0.36 strength=0.5
  event sfx "boom" t=0.36 sfx="sfx_slam_heavy"
The arm swings UP to +150 (the tell), then DOWN through the front to
+30 (the strike lands), then recovers. Wind-up and strike poses are
very different silhouettes - blocky rigs live or die on that.
