# Runtime: animator, stride matching, foot locking, props, hand targets, control

Read this when: clips run in the page: animator layers and masks, stride matching, foot locking, props and sockets, hand targets, rate vs stride, the blend matrix, the simulation-to-animation contract, crowds.

Contents
1. Order of work per frame
2. Animator
3. Stride matching and foot locking
4. Props: grip, sockets, hand targets, second hand
5. Control and camera
6. Speed: split it between playback rate and stride
7. Blend times per transition, traits per state
8. Semantic contract between simulation and animation
9. Crowds at scale

## 1. Order of work per frame

1. Controller: input → speed, heading, jump physics, collisions (circles are enough for a courtyard).
2. `Animator.update(dt, {speed, grounded, vy, sitting})` → pose, root offset, events, IK requests. In a game the
   argument is the full simulation state of §8 (the animator only reads it).
3. `CharacterRig.setPose(pose, root)`.
4. Prop hand target (right arm IK + wrist turn), then second hand on the prop (left arm IK).
5. Foot locking (leg IK).
6. Spring chains (hair, tail, ears), then cloth — both read colliders from the final skeleton.
7. Events → sound, effects, gameplay (launch, impact on a target).
Sub-systems in their own `try/catch`; NaN bones counted in `__check()`.

## 2. Animator

- Idle always sampled; walk and run sampled on **one shared phase** and blended by speed (walk weight 0→1 over
  0–0.6 m/s, run 1.4–3.2 m/s), so feet stay in step during the blend.
- Phase advances by `speed / cycleMeters`; cycle meters come from stride calibration (§3).
- Air state blends rise/fall poses by vertical speed; sit is a state with its own loop.
- One-shot layer on top: fade in/out, optional mask, `lockMove` (with `releaseEarly` to hand control back before the
  very end), optional `ik` weights and `hand` targets sampled from the clip.
- `busy()` blocks new actions; a hit may interrupt.

## 3. Stride matching and foot locking

- **Calibrate** each cycle once per character: play it in place, follow each foot inside its planted window
  (`footLock`), sum its backward travel, divide by the window length → meters per cycle. Runs have flight phases:
  "lowest foot" sampling under-measured the run by 40 %.
- **Lock** a planted foot with leg IK: when its window starts, store the ball-of-foot world position; while inside,
  solve thigh + shin so the ball stays there and restore the foot's animated world rotation; release over 0.1 s when the
  window ends. Lock only while walking (not during `lockMove` actions, in the air or seated).
- Move the character at constant speed; the lock absorbs the clip's uneven foot speed. Measured on demo 08: slide
  0.67 → 0.016 m/s walking, 1.1 → 0.13 m/s running. Report the lock error: when it grows (> 5 cm) the leg cannot reach,
  fix the cycle.
- Root motion taken from the planted foot (moving the body by what the foot pushed back) looked attractive but made
  the body surge with every uneven key: prefer constant speed + locking.

## 4. Props: grip, sockets, hand targets, second hand

- **Where the prop sits:** where the author put it in the hand. Fix it at build time (rest pose, `hold_with`,
  `rigging.md` §1). At load, measure the prop's frame without moving it (`propFrame`: long axis by power iteration on
  the vertex covariance, the end farther from the hand = tip, grip point = the hand's vertex center projected on the
  axis, `boneVertexCenter`).
- **Close the hand:** the holding hand has finger bones and a grip pose in the stand pose, so every clip keeps it
  closed. Retarget the author's grip from their pose when it exists (finger rotations converted to character-space
  deltas: `d = Rw · basis · Rw⁻¹`, then Blender→three axes; demo 08: 38–47° per finger joint).
- **Re-seat a prop** (`regripProp`: handle 5 cm from its end in the socket, head along −Y at rest, working side +Z)
  only when there is no authored placement (a prop added later); then pose the fingers around the new grip.
- A code-made character gets the same grip relation as the reference, so FK poses (stand, walk, run) point both props
  the same way. Solve stand-pose angles numerically from the rest prop axis (forward-down at rest in demo 08).
- The prop is a child of the `prop.R` socket: it follows the hand exactly, with no skinning.
- **Hand target** (clip `hand` track: position in character space, prop direction, weight): two-bone IK on the arm with
  the elbow pole down-out, then turn the hand by the shortest arc so the prop axis points along the direction. Several
  keys make an arc (a swing over the shoulder and through, a spin into a thrust).
- **Second hand** on a point along the handle (11 cm from the first hand) by two-bone IK, weight from the clip's `ik`
  track. Target the palm, not the wrist bone (otherwise ~5 cm short); check reach before writing the pose.

## 5. Control and camera

- Input relative to the camera: forward = away from the camera, right = camera right (derive both vectors; one sign error
  inverts strafing). Scripted test runs use **world-space** input.
- Every way of moving has an on-screen control, not only a held key: a Run toggle (button + R) next to the action
  buttons; holding Shift inverts it. *Why:* the demo 08 reviewer used the buttons and reported "no run action" while
  running was only on a held Shift.
- Speeds and turn rates by motion style: `game-feel.md` §2.
- Jump: launch on the clip event (not on the key press) so the crouch shows; land when y reaches the ground, play the
  land clip with an impact sound scaled by the fall speed.
- Third-person camera: orbit by drag, zoom by wheel, follow with damping, pull in when an obstacle stands between the
  target and the camera (`scenewright-procedural` `camera.md`).
- Two characters side by side (A/B) share one controller and are offset along the character's X axis.

## 6. Speed: split it between playback rate and stride

When the character moves faster or slower than a cycle's authored speed, do not only speed the clip up: split the ratio
`r = speed / clipSpeed` into a **playback-rate** part and a **stride** part, `rate = r^k`, `stride = r / rate`, with
`k ≈ 0.6` at walking speeds falling to `≈ 0.32` at run speeds (more stride when running), and clamp the rate to ~0.75–1.4
(browser city game case study). Real gait does both: cadence rises with speed (walk ≈ 0.53 + 0.29 × v Hz), and so does step
length, capped near 1.3 × leg length. *Why:* rate alone makes a fast walk look like a sped-up film and a slow one like
wading; stride alone makes legs reach unnaturally. Stride is applied by scaling the leg swing amplitude (and the foot-lock
calibration of §3 per stride factor). Align every locomotion clip on the same event (left-foot touchdown, `clips.md` §9),
so blends between them keep feet in step.

## 7. Blend times per transition, traits per state

- A table `blend[from][to]` (with a default row and column) sets crossfade times: 0.08 s into an attack, 0.15 s run → walk,
  0.3–0.4 s land → idle. *Why:* one global blend time is always wrong somewhere: too slow for attacks, too abrupt for
  settling.
- Each state carries **traits**: foot-IK weight (1 on ground, 0 in the air or mid-attack), look-at weight, hand-IK weight
  (prop held, ledge grab), and which root frame it uses. The animator blends the traits with the same weights as the
  poses, so IK fades in and out with the state instead of popping.

## 8. Semantic contract between simulation and animation

The game simulation (movement, combat, traversal: `scenewright-gameplay`) publishes one state object per frame; the animator only
reads it and never moves the character:

```
{ mode: 'ground'|'air'|'swing'|'wall'|'combat'|..., sub: 'skid'|'land'|..., tInMode, speed, vel, vy, grounded,
  turnRate, bank, landSeverity, contacts: {L, R, hand}, action: {name, t, phase}, trick }
```

*Why:* when gameplay and animation share variables both ways, every fix on one side breaks the other; with a one-way
contract either side can be rewritten and tested alone (scripted runs feed recorded states into the animator). Game-feel
values that depend on both (landing severity, time scale) are computed once in the simulation and read here.

**Quaternion blending with hemisphere memory:** q and −q are the same rotation; a weighted blend that picks the sign per
frame flips a joint by up to 180° in one frame when an input crosses the hemisphere boundary (seen as a 134° snap in the
case study). Align every input to the **previous frame's output** before blending (`qBlendStable` in
`templates/motion-feel.js`). Slerp between two inputs is already safe (`qSlerp` aligns them).

## 9. Crowds at scale

For many walking people or animals, a skinned mesh per character is too expensive (one draw and one skeleton update
each). A browser city game case study draws thousands of pedestrians like this; scale it down for the light profile:
- **Bake clips into a texture:** per frame, each bone's 3×4 matrix (3 RGBA texels); rows = frames of all clips
  (~18 bones × 3 texels wide, ~2000 rows for 14 clips ≈ 2 MB at float32; use half-float on the light profile).
- **Skin on the GPU per instance:** each instance carries its clip row offset, length, speed, start time (and a crossfade
  target); the vertex shader fetches and blends two frames. Thousands of characters, one draw per (variant, LOD).
- **Pools per variant × LOD** (e.g. 2 LODs on the light profile: full near, ~1/3 vertices mid; beyond that a card or
  nothing); outfit colours by region id per vertex, tinted per instance (code-only materials).
- **Blob contact shadows:** one instanced draw of soft dark ellipses under the feet (feet positions from the same baked rows),
  up to a few hundred within ~60 m. Real shadow maps only for the hero.
- **Streaming:** seed each block or cell by its id, populate within a radius, release beyond a larger one (hysteresis),
  at most **N spawns per frame** (3 is plenty), the rest wait. Nearby look-alikes (same variant and colours within ~20 m)
  are re-dressed from a derived seed (a few tries): an **anti-clone pass**.
- Clips authored with this skill's character-space clips can be baked into the same format by sampling the runtime pose.
