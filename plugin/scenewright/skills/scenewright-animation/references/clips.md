# Clips: axes, cycles vs actions, digitigrade legs, timing, events, hard poses

Read this when: you write or fix a clip: axes and signs, mirroring, cycles vs one-shot actions, digitigrade legs, timing tables, events, hard poses such as raised arms.

Contents
1. Write rotations in character space
2. Stand pose first
3. Cycles vs actions
4. Digitigrade walk and run
5. Actions used in demo 08
6. Game-feel tracks
7. Events
8. Hard poses: targets, not guesses
9. Aligning locomotion clips

## 1. Write rotations in character space

A key is Euler degrees about the **character's** axes as seen in the rest pose, applied Z, then Y, then X
(three.js order `'XYZ'`). The runtime turns it into a bone rotation with the bone's rest orientation:
`local = restLocal · (restWorld⁻¹ · delta · restWorld)`. A child's delta applies first, then its parents' (natural
hierarchy). Same names ⇒ the same clip drives a Blender-exported rig and a code skeleton, whatever their bone rolls.

Signs (X = character's left, Y up, Z forward):

| Bone | Rotation | Effect |
|---|---|---|
| Hanging limb (thigh, lowered arm) | X < 0 / X > 0 | swing forward / back |
| T-pose left arm | Z < 0 / Z > 0 | lower / raise (right arm: opposite sign) |
| T-pose left forearm | Y < 0 | elbow bends forward (right: Y > 0); X twists around the arm |
| Spine, neck, head | X > 0 / Y > 0 / Z < 0 | bend forward / turn left / lean left |
| Shin | X > 0 | knee flexes (shin back) |

The table holds at the rest pose only. Once a limb is raised the same sign swings it the other way: X < 0 brings a
**hanging** arm forward but a **raised** arm backward (demo 08's first wave put the hand behind the head). Solve every
raised-arm pose (wave, salute, overhead) with forward kinematics on the measured joints or with a hand target; never by
reusing signs from hanging limbs.

Mirror left → right: keep X, negate Y and Z, swap `left/right`, `.L/.R` (also inside chain names `ear.L_1`). Write the
left side and mirror it.

## 2. Stand pose first

Everything blends from the stand pose (arms relaxed from the T-pose about 70°, slight elbow bend, fingers curled, the
prop hand set so the prop points forward-down). Actions only list the bones they change; `timeline()` fills the rest
from the stand pose so fades never pass through the T-pose.

## 3. Cycles vs actions

- **Cycles** (idle, walk, run) loop on a phase 0..1 and interpolate with a **time-aware Catmull-Rom spline**
  (`splineVec`): velocity stays continuous through keys. *Why:* per-key smoothstep stopped joints at every key; the
  planted foot moved back 0–48 mm per frame and the body surged.
- **Actions** (jump parts, cast, strike, hit, wave, bow) are pose-to-pose with per-key easing: `snap` for strikes
  (fast start, long settle), `out` for impacts, `smooth` for holds and returns. Anticipation before every big move,
  overshoot after hits.
- Fades: 0.1–0.25 s in, 0.2–0.35 s out; `lockMove` for actions that plant the character; masks (`upper`, `leftArm`) for
  actions that can run while walking (wave).

## 4. Digitigrade walk and run

Keys per leg: thigh, shin, foot (metatarsus), toes. While a foot is planted the four X angles sum to about 0 so the toes
lie flat (toes take what the others leave). The other leg is the same keys shifted by half a cycle.

| Phase | Walk: thigh, shin, foot, toes | Run: thigh, shin, foot, toes |
|---|---|---|
| contact | −34, 10, −2, 26 | −46, 22, −14, 38 |
| loading | −20, 26, −16, 10 | −24, 52, −40, 12 |
| mid / push | 2, 14, −10, −6 → 24, 8, 18, −50 | 34, 12, 26, −72 |
| lift, swing | 14, 50, −14, −20 → −24, 62, −52, 0 | 26, 100, −50, −16 → −78, 110, −70, 12 |

(Action-anime values, `game-feel.md`; real-life amplitudes are about 25 % smaller and read as timid.)
Root bob (walk ±2 cm, run −5…+3.5 cm, low on loading), pelvis twist ±6–9°, counter-twist in the chest, arms opposite to
the legs; the prop arm swings less (weight in the hand). Planted windows: walk 0–0.5 / 0.5–1, run 0–0.3 / 0.5–0.8
(`footLock`). Footstep events at the contacts. Cycle length (meters per cycle) is **measured**, not guessed
(`runtime.md` §3): 1.15 m walk and 2.6 m run for a 1.62 m fox.

## 5. Actions used in demo 08 (durations)

| Action | Duration | Shape (action anime) |
|---|---|---|
| jump start | 0.12 s | crouch with squash, `launch` at 0.1 s; air poses rise (stretched, one knee high) / fall by vertical speed; land 0.38 s |
| cast | 1.55 s | pull the prop low and back (0.15 s) → whip it through the side and thrust it overhead (`snap`, 0.12 s) → hold the pose 0.7 s → return; free hand opens forward |
| strike | 0.95 s | coil 0.13 s (torso turned away, prop over the shoulder) → arc through in 0.08 s with a lunge → hold the follow-through → recover; hit-stop on contact |
| get hit | 0.75 s | snap back in 0.06 s with knock-back, white flash, overshoot forward, settle |
| wave | 1.7 s | left arm and upper body, three quick waves |
| bow | 1.35 s | crisp bow in 0.2 s, hold 0.5 s, crisp return |
| sit | state | blend toward a seated loop (hips down 0.5 m), stand up on any move key |

## 6. Game-feel tracks

Action clips may carry `squash` ([t, [width, height]]), `shake` ([t, amount]), `flash` ([start, duration]), `trail`
([start, end]) and `hand` targets; values and use in `game-feel.md`.

## 7. Events

`events: [[time, name]]` per clip (cycles in phase). The animator reports every event crossed this frame, also across
loop wraps and at large time steps, once each. Put events on the contact frame, not on the key before it.

## 8. Hard poses: targets, not guesses

When a pose has to put a hand or a prop somewhere (prop overhead, two hands on a handle), drive it with a **hand
target** (position in character space + prop direction) solved by IK at runtime (`runtime.md` §4), or search the angles
numerically with forward kinematics on the measured joints. Check reach first: shoulder→wrist length is often short on
stylized characters (0.38 m on demo 08's fox), so "two hands on a handle far in front of the face" is impossible.

## 9. Aligning locomotion clips

All locomotion cycles (walk, jog, run, sprint, strafe) start at the **same event**, e.g. left-foot touchdown at phase 0, so
blending on a shared phase (`runtime.md` §2) keeps the feet in step. Find the touchdown automatically: per frame, the
planted foot is the one whose world-space speed (with the root held still) is near the clip's median minimum; the
touchdown is where that foot's speed drops below a threshold. Shift the clip's phase so it lands at 0 and record it in the
clip (`events`, `footLock`). *Why:* hand-aligned clips drift by a few frames and the blend makes the feet scissor.
