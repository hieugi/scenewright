# Runtime: animator, stride matching, foot locking, props, hand targets, control

## 1. Order of work per frame

1. Controller: input → speed, heading, jump physics, collisions (circles are enough for a courtyard).
2. `Animator.update(dt, {speed, grounded, vy, sitting})` → pose, root offset, events, IK requests.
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
