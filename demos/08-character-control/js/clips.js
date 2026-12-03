// Template of scenewright-animation (templates/clips.js); demos/08-character-control/js/clips.js is the same file. Free to use (MIT).
// clips.js — the clip library, shared by both characters (same standard bone names). Style: action anime (the reviewer's
// choice): exaggerated poses, short anticipation, very fast actions, held end poses, fast blends.
// Rotations: Euler degrees about CHARACTER axes at the rest (T) pose; X = character's left, Y = up, Z = forward.
//   limb hanging down:  X < 0 swings it forward, X > 0 back
//   T-pose left arm:    Z < 0 lowers it, Z > 0 raises it; Y < 0 bends it forward (elbow flex for the forearm)
//   spine / neck / head: X > 0 bends forward, Y > 0 turns to the character's left, Z < 0 leans left
// Right side = mirror of the left (X kept, Y and Z negated): write left-side numbers and mirror them.
// Digitigrade legs: UpperLeg (thigh), LowerLeg (shin), Foot (long metatarsus, the "backward knee" is the hock),
// Toes. While a foot is planted, thigh + shin + foot + toes X angles sum to ~0 so the toes lie flat.
import { mirrorPose } from './anim-core.js';

const ARM_DOWN = 72;          // T-pose to relaxed arms

// merge left-side keys with their mirror: L(keys) -> {leftX: keys, rightX: mirrored keys}
function both(left) { const out = { ...left }; for (const [k, v] of Object.entries(left)) out[mirrorName(k)] = v.map(([t, e, ez]) => [t, [e[0], -e[1], -e[2]], ez]); return out; }
function mirrorName(k) { return k.startsWith('left') ? 'right' + k.slice(4) : k; }
// phase-shift a key list by half a cycle (other leg in a cycle)
function shift(keys, d = 0.5) { return keys.map(([t, e, ez]) => [(t + d) % 1, e, ez]).sort((a, b) => a[0] - b[0]); }
// constant pose -> single-key tracks
function hold(pose) { const o = {}; for (const [k, v] of Object.entries(pose)) o[k] = [[0, v]]; return o; }
// a timeline of poses -> tracks: [[t, {bone: euler}, ease], ...]; bones missing in a pose keep the stand pose
function timeline(frames, base) {
  const bones = new Set(); for (const [, p] of frames) Object.keys(p).forEach(b => bones.add(b));
  Object.keys(base).forEach(b => bones.add(b));
  const out = {};
  for (const b of bones) out[b] = frames.map(([t, p, ez]) => [t, p[b] || base[b] || [0, 0, 0], ez]);
  return out;
}

// ------------------------------------------------------------------------------------------------ prop-hand grip
// The hand that holds the wrench closes its fingers around the handle in every clip. Retargeted from the model
// author's own pose (their finger rotations converted to character-space deltas): the prop was placed in the hand by
// that pose, so the same finger curl closes exactly around it. A character without finger bones simply skips these.
export const GRIP_R = {
  rightIndexProximal: [-0.1, 0.2, 38.1],
  rightIndexIntermediate: [-0.3, 0.4, 38.1],
  rightIndexDistal: [0.1, -0.1, 38.1],
  rightMiddleProximal: [1.6, 1.2, 47.2],
  rightMiddleIntermediate: [1.2, 1.6, 47.2],
  rightMiddleDistal: [1.5, 1.2, 47.2],
  rightRingProximal: [0.8, 0.7, 41.9],
  rightRingIntermediate: [0.4, 0.9, 41.9],
  rightRingDistal: [0.5, 0.3, 41.9],
  rightLittleProximal: [1.4, 1.2, 46.8],
  rightLittleIntermediate: [1.0, 1.4, 46.8],
  rightLittleDistal: [1.1, 0.9, 46.8],
  rightThumbMetacarpal: [-5.5, 12.6, 8.8],
  rightThumbProximal: [-11.5, 22.2, 7.7],
  rightThumbDistal: [-6.6, 13.1, 2.9]
};

// ------------------------------------------------------------------------------------------------ stand pose
// Confident stand: chest up, weight on the right leg (hips tilt, left knee relaxed), wrench forward-down in the right
// hand (the hand is modeled closed around it; at rest the wrench points forward from the fist).
export const STAND = {
  hips: [0, 4, 3], spine: [-2, -2, -2], chest: [-3, -3, 0], neck: [2, 0, 0], head: [-2, 6, -2],
  leftShoulder: [0, 0, -4], rightShoulder: [0, 0, 6],
  leftUpperArm: [6, 4, -ARM_DOWN + 2], rightUpperArm: [-8, 0, ARM_DOWN - 6],
  leftLowerArm: [0, -22, 0], rightLowerArm: [30, 6, 0],
  leftHand: [0, 0, -10], rightHand: [0, -30, 0],
  leftUpperLeg: [-4, 0, -3], leftLowerLeg: [8, 0, 0], leftFoot: [-5, 0, 0], leftToes: [1, 0, 0],
  rightUpperLeg: [0, 0, 3],
  leftIndexProximal: [0, 0, -14], leftMiddleProximal: [0, 0, -18], leftRingProximal: [0, 0, -22], leftLittleProximal: [0, 0, -26],
  leftIndexIntermediate: [0, 0, -16], leftMiddleIntermediate: [0, 0, -20], leftRingIntermediate: [0, 0, -24], leftLittleIntermediate: [0, 0, -28],
  leftThumbProximal: [0, 12, 0],
  ...GRIP_R,
};
const S = STAND;
const withStand = p => ({ ...S, ...p });

// ------------------------------------------------------------------------------------------------ idle (loop 3.2 s)
const idle = {
  duration: 3.2, loop: true,
  keys: {
    ...hold(S),
    chest: [[0, [-3, -3, 0]], [1.4, [-5, -3, 0]], [3.2, [-3, -3, 0]]],
    head: [[0, [-2, 6, -2]], [1.1, [0, 12, -3]], [2.3, [-3, 2, 0]], [3.2, [-2, 6, -2]]],
    leftUpperArm: [[0, S.leftUpperArm], [1.4, [8, 4, -ARM_DOWN + 5]], [3.2, S.leftUpperArm]],
    rightUpperArm: [[0, S.rightUpperArm], [1.4, [-6, 0, ARM_DOWN - 9]], [3.2, S.rightUpperArm]],
  },
  root: [[0, [0, 0, 0]], [1.4, [0, -0.008, 0]], [3.2, [0, 0, 0]]],
};

// ------------------------------------------------------------------------------------------------ walk (phase 0..1)
// Brisk, springy walk: bigger strides and arm swing than real life, pelvis turn, chest counter-turn, 3 cm bounce.
const walkLeg = {
  leftUpperLeg: [[0, [-34, 0, 0]], [0.15, [-20, 0, 0]], [0.35, [2, 0, 0]], [0.5, [24, 0, 0]], [0.62, [14, 0, 0]], [0.78, [-24, 0, 0]], [0.92, [-38, 0, 0]]],
  leftLowerLeg: [[0, [10, 0, 0]], [0.15, [26, 0, 0]], [0.35, [14, 0, 0]], [0.5, [8, 0, 0]], [0.62, [50, 0, 0]], [0.78, [62, 0, 0]], [0.92, [20, 0, 0]]],
  leftFoot: [[0, [-2, 0, 0]], [0.15, [-16, 0, 0]], [0.35, [-10, 0, 0]], [0.5, [18, 0, 0]], [0.62, [-14, 0, 0]], [0.78, [-52, 0, 0]], [0.92, [-8, 0, 0]]],
  leftToes: [[0, [26, 0, 0]], [0.15, [10, 0, 0]], [0.35, [-6, 0, 0]], [0.5, [-50, 0, 0]], [0.62, [-20, 0, 0]], [0.78, [0, 0, 0]], [0.92, [14, 0, 0]]],
};
const walk = {
  duration: 1, loop: true, cycleMeters: 1.3,
  keys: {
    ...hold(S),
    ...walkLeg,
    rightUpperLeg: shift(walkLeg.leftUpperLeg), rightLowerLeg: shift(walkLeg.leftLowerLeg),
    rightFoot: shift(walkLeg.leftFoot), rightToes: shift(walkLeg.leftToes),
    leftUpperArm: [[0, [28, 2, -ARM_DOWN + 4]], [0.5, [-30, 6, -ARM_DOWN + 6]]],
    leftLowerArm: [[0, [0, -12, 0]], [0.5, [0, -42, 0]]],
    rightUpperArm: [[0, [-18, 0, ARM_DOWN - 8]], [0.5, [12, 0, ARM_DOWN - 8]]],
    rightLowerArm: [[0, [30, 14, 0]], [0.5, [30, 2, 0]]],
    hips: [[0, [0, -10, 0]], [0.35, [0, 0, 5]], [0.5, [0, 10, 0]], [0.85, [0, 0, -5]]],
    spine: [[0, [5, 4, 0]], [0.5, [5, -4, 0]]],
    chest: [[0, [0, 7, 0]], [0.5, [0, -7, 0]]],
    head: [[0, [-3, -5, 0]], [0.25, [0, 0, 0]], [0.5, [-3, 5, 0]], [0.75, [0, 0, 0]]],
  },
  root: [[0, [0, -0.012, 0]], [0.15, [0.006, -0.036, 0]], [0.35, [0.018, 0.014, 0]], [0.5, [0, -0.012, 0]], [0.65, [-0.006, -0.036, 0]], [0.85, [-0.018, 0.014, 0]]],
  events: [[0.0, 'footL'], [0.5, 'footR']],
  footLock: { left: [0.0, 0.5], right: [0.5, 1.0] },
};

// ------------------------------------------------------------------------------------------------ run (phase 0..1)
// Anime run: strong forward lean, high knees, long flight; free arm pumps, the wrench trails behind.
const runLeg = {
  leftUpperLeg: [[0, [-46, 0, 0]], [0.12, [-24, 0, 0]], [0.28, [34, 0, 0]], [0.45, [26, 0, 0]], [0.7, [-78, 0, 0]], [0.88, [-60, 0, 0]]],
  leftLowerLeg: [[0, [22, 0, 0]], [0.12, [52, 0, 0]], [0.28, [12, 0, 0]], [0.45, [100, 0, 0]], [0.7, [110, 0, 0]], [0.88, [44, 0, 0]]],
  leftFoot: [[0, [-14, 0, 0]], [0.12, [-40, 0, 0]], [0.28, [26, 0, 0]], [0.45, [-50, 0, 0]], [0.7, [-70, 0, 0]], [0.88, [-20, 0, 0]]],
  leftToes: [[0, [38, 0, 0]], [0.12, [12, 0, 0]], [0.28, [-72, 0, 0]], [0.45, [-16, 0, 0]], [0.7, [12, 0, 0]], [0.88, [30, 0, 0]]],
};
const run = {
  duration: 1, loop: true, cycleMeters: 2.6,
  keys: {
    ...hold(S),
    ...runLeg,
    rightUpperLeg: shift(runLeg.leftUpperLeg), rightLowerLeg: shift(runLeg.leftLowerLeg),
    rightFoot: shift(runLeg.leftFoot), rightToes: shift(runLeg.leftToes),
    leftUpperArm: [[0, [50, 0, -58]], [0.5, [-55, 0, -62]]],
    leftLowerArm: [[0, [0, -80, 0]], [0.5, [0, -110, 0]]],
    leftHand: [[0, [0, 0, -20]]],
    // wrench arm swept back and out, the wrench trailing
    rightUpperArm: [[0, [38, 0, 52]], [0.5, [30, 0, 56]]],
    rightLowerArm: [[0, [30, 20, 0]], [0.5, [30, 12, 0]]],
    rightHand: [[0, [0, -10, -20]]],
    hips: [[0, [10, -12, 0]], [0.5, [10, 12, 0]]],
    spine: [[0, [16, 6, 0]], [0.5, [16, -6, 0]]],
    chest: [[0, [8, 12, 0]], [0.5, [8, -12, 0]]],
    neck: [[0, [-12, 0, 0]]],
    head: [[0, [-10, -5, 0]], [0.5, [-10, 5, 0]]],
  },
  root: [[0, [0, -0.035, 0]], [0.12, [0.008, -0.07, 0]], [0.28, [0.016, 0.0, 0]], [0.38, [0.008, 0.055, 0]],
         [0.5, [0, -0.035, 0]], [0.62, [-0.008, -0.07, 0]], [0.78, [-0.016, 0.0, 0]], [0.88, [-0.008, 0.055, 0]]],
  events: [[0.0, 'footL'], [0.5, 'footR']],
  footLock: { left: [0.0, 0.26], right: [0.5, 0.76] },
};

// ------------------------------------------------------------------------------------------------ jump
const CROUCH = {
  hips: [8, 0, 0],
  leftUpperLeg: [-50, 0, -6], rightUpperLeg: [-50, 0, 6], leftLowerLeg: [96, 0, 0], rightLowerLeg: [96, 0, 0],
  leftFoot: [-58, 0, 0], rightFoot: [-58, 0, 0], leftToes: [12, 0, 0], rightToes: [12, 0, 0],
  spine: [22, 0, 0], chest: [10, 0, 0], head: [-18, 0, 0],
  leftUpperArm: [50, 0, -50], rightUpperArm: [46, 0, 54], leftLowerArm: [0, -30, 0],
};
const jumpStart = {
  duration: 0.12, lockMove: true, fadeIn: 0.03, fadeOut: 0.02,
  keys: timeline([[0, {}], [0.09, CROUCH, 'out'], [0.12, CROUCH]], S),
  root: [[0, [0, 0, 0]], [0.09, [0, -0.17, 0], 'out'], [0.12, [0, -0.15, 0]]],
  events: [[0.1, 'launch']],
  squash: [[0, [1, 1]], [0.09, [0.9, 1.06], 'out'], [0.12, [0.92, 1.05]]],
};
// rise: stretched, arms thrown up and back, one knee high (anime hero jump)
const jumpRise = {
  duration: 1, keys: hold(withStand({
    hips: [-6, 0, 0], spine: [-12, 0, 0], chest: [-10, 0, 0], neck: [-4, 0, 0], head: [-10, 0, 0],
    leftUpperLeg: [-70, 0, -8], rightUpperLeg: [12, 0, 6], leftLowerLeg: [110, 0, 0], rightLowerLeg: [36, 0, 0],
    leftFoot: [-70, 0, 0], rightFoot: [-20, 0, 0], leftToes: [20, 0, 0], rightToes: [-20, 0, 0],
    leftUpperArm: [-60, 0, -10], rightUpperArm: [20, 0, 20], leftLowerArm: [0, -20, 0], rightLowerArm: [30, 30, 0],
  })), root: [[0, [0, 0, 0]]],
};
// apex/fall: tucked, then legs reach for the ground
const jumpFall = {
  duration: 1, keys: hold(withStand({
    spine: [10, 0, 0], chest: [6, 0, 0], head: [8, 0, 0],
    leftUpperLeg: [-34, 0, -8], rightUpperLeg: [-20, 0, 8], leftLowerLeg: [44, 0, 0], rightLowerLeg: [36, 0, 0],
    leftFoot: [-22, 0, 0], rightFoot: [-20, 0, 0], leftToes: [16, 0, 0], rightToes: [16, 0, 0],
    leftUpperArm: [-20, 0, -28], rightUpperArm: [-20, 0, 34], leftLowerArm: [0, -24, 0],
  })), root: [[0, [0, 0, 0]]],
};
const LAND = { ...CROUCH, spine: [30, 0, 0], chest: [12, 0, 0], head: [-24, 0, 0], leftUpperArm: [-20, 0, -40], rightUpperArm: [-30, 0, 46], leftLowerArm: [0, -20, 0] };
const land = {
  duration: 0.38, lockMove: true, releaseEarly: 0.2, fadeIn: 0.02, fadeOut: 0.12,
  keys: timeline([[0, LAND], [0.05, LAND, 'out'], [0.38, {}, 'out']], S),
  root: [[0, [0, -0.1, 0]], [0.05, [0, -0.19, 0], 'out'], [0.38, [0, 0, 0], 'out']],
  squash: [[0, [0.86, 1.08]], [0.07, [0.9, 1.05], 'out'], [0.22, [1.03, 0.99]], [0.38, [1, 1]]],
};

// ------------------------------------------------------------------------------------------------ cast: spin, thrust, hold
// The right hand follows targets (hand track: position in character space, wrench direction); reach from the shoulder
// is ~0.38 m, so the overhead target sits just above the head. The free hand opens toward the front.
const CAST_LOW = {
  hips: [8, -18, 0], spine: [16, -16, 0], chest: [6, -14, 0], head: [-6, 22, 0],
  leftUpperArm: [10, 0, -40], leftLowerArm: [0, -70, 0],
  leftUpperLeg: [-30, 0, -10], leftLowerLeg: [50, 0, 0], leftFoot: [-24, 0, 0], leftToes: [4, 0, 0],
  rightUpperLeg: [10, 0, 10], rightLowerLeg: [30, 0, 0], rightFoot: [-20, 0, 0], rightToes: [-20, 0, 0],
};
const CAST_UP = {
  hips: [-4, 10, 0], spine: [-10, 8, 0], chest: [-12, 10, 0], neck: [-6, 0, 0], head: [-20, -6, 0],
  leftShoulder: [0, 0, 6], leftUpperArm: [-70, -10, -10], leftLowerArm: [0, -10, 0], leftHand: [0, 0, 20],
  leftIndexProximal: [0, 0, 0], leftMiddleProximal: [0, 0, 0], leftRingProximal: [0, 0, 0], leftLittleProximal: [0, 0, 0],
  leftIndexIntermediate: [0, 0, 0], leftMiddleIntermediate: [0, 0, 0], leftRingIntermediate: [0, 0, 0], leftLittleIntermediate: [0, 0, 0],
  leftUpperLeg: [6, 0, -6], leftLowerLeg: [6, 0, 0], leftFoot: [10, 0, 0], leftToes: [-22, 0, 0],
  rightUpperLeg: [-6, 0, 6], rightLowerLeg: [4, 0, 0], rightFoot: [4, 0, 0], rightToes: [-2, 0, 0],
};
const cast = {
  duration: 1.55, lockMove: true, fadeIn: 0.06, fadeOut: 0.16,
  keys: timeline([[0, {}], [0.15, CAST_LOW, 'out'], [0.27, CAST_UP, 'snap'], [0.95, { ...CAST_UP, head: [-22, -2, 0] }], [1.55, {}, 'smooth']], S),
  root: [[0, [0, 0, 0]], [0.15, [0, -0.09, 0], 'out'], [0.27, [0, 0.05, 0], 'snap'], [0.95, [0, 0.04, 0]], [1.55, [0, 0, 0]]],
  hand: [
    [0, [-0.3, 0.82, 0.16], [0.2, -0.6, 0.8], 0],
    [0.15, [-0.24, 0.8, -0.06], [-0.2, -0.5, -0.8], 1, 'out'],        // pulled low and back (charge)
    [0.21, [-0.22, 1.12, 0.06], [0.6, 0.6, 0.5], 1, 'linear'],        // whip through the side
    [0.27, [-0.08, 1.46, 0.08], [0, 1, 0.1], 1, 'snap'],              // thrust overhead
    [0.95, [-0.08, 1.47, 0.08], [0, 1, 0.08], 1],
    [1.55, [-0.3, 0.82, 0.16], [0.2, -0.6, 0.8], 0, 'smooth'],
  ],
  events: [[0.05, 'castCharge'], [0.27, 'cast']],
  shake: [[0.27, 0.45]],
};

// ------------------------------------------------------------------------------------------------ strike: coil, whip, hold
const COIL = {
  hips: [0, -22, 0], spine: [-6, -26, 0], chest: [-6, -30, 0], head: [0, 34, 0],
  leftUpperArm: [-40, 0, -30], leftLowerArm: [0, -60, 0],
  leftUpperLeg: [-26, 0, -8], leftLowerLeg: [30, 0, 0], leftFoot: [-10, 0, 0], leftToes: [6, 0, 0],
  rightUpperLeg: [14, 0, 8], rightLowerLeg: [24, 0, 0], rightFoot: [-6, 0, 0], rightToes: [-20, 0, 0],
};
const SLASH = {
  hips: [10, 24, 0], spine: [18, 26, 0], chest: [10, 30, 0], head: [10, -20, 0],
  leftUpperArm: [30, 0, -70], leftLowerArm: [0, -20, 0],
  leftUpperLeg: [-46, 0, -10], leftLowerLeg: [56, 0, 0], leftFoot: [-14, 0, 0], leftToes: [4, 0, 0],
  rightUpperLeg: [24, 0, 10], rightLowerLeg: [24, 0, 0], rightFoot: [16, 0, 0], rightToes: [-64, 0, 0],
};
const strike = {
  duration: 0.95, lockMove: true, fadeIn: 0.05, fadeOut: 0.2,
  keys: timeline([[0, {}], [0.13, COIL, 'out'], [0.21, SLASH, 'snap'], [0.45, { ...SLASH, spine: [20, 30, 0] }], [0.95, {}, 'smooth']], S),
  root: [[0, [0, 0, 0]], [0.13, [0, -0.05, -0.06], 'out'], [0.21, [0, -0.09, 0.2], 'snap'], [0.45, [0, -0.08, 0.22]], [0.95, [0, 0, 0], 'smooth']],
  hand: [
    [0, [-0.3, 0.82, 0.16], [0.2, -0.6, 0.8], 0],
    [0.13, [-0.24, 1.42, -0.12], [-0.3, 0.4, -0.85], 1, 'out'],       // wrench cocked over the right shoulder
    [0.16, [-0.3, 1.36, 0.2], [-0.4, 0.8, 0.4], 1, 'in'],             // whip: arc over the top
    [0.19, [-0.05, 1.08, 0.42], [0.3, -0.1, 1], 1, 'linear'],
    [0.21, [0.12, 0.88, 0.34], [0.6, -0.55, 0.6], 1, 'snap'],         // through and low across
    [0.45, [0.14, 0.86, 0.32], [0.6, -0.6, 0.55], 1],
    [0.95, [-0.3, 0.82, 0.16], [0.2, -0.6, 0.8], 0, 'smooth'],
  ],
  events: [[0.13, 'swing'], [0.19, 'impact']],
  trail: [0.13, 0.3],
};

// ------------------------------------------------------------------------------------------------ hit react: snap back, knock-back, recover
const RECOIL = {
  hips: [-10, 0, 6], spine: [-26, 0, 8], chest: [-14, 0, 4], neck: [-12, 0, 0], head: [-26, 0, 10],
  leftUpperArm: [-50, 0, -20], rightUpperArm: [-40, 0, 30], leftLowerArm: [0, -50, 0], rightLowerArm: [30, 30, 0],
  leftUpperLeg: [12, 0, -8], rightUpperLeg: [-26, 0, 8], rightLowerLeg: [40, 0, 0], rightFoot: [-20, 0, 0], rightToes: [10, 0, 0],
};
const hurt = {
  duration: 0.75, lockMove: true, fadeIn: 0.02, fadeOut: 0.2,
  keys: timeline([[0, {}], [0.06, RECOIL, 'snap'], [0.22, { ...RECOIL, spine: [-14, 0, 6] }], [0.4, { spine: [10, 0, 0], chest: [6, 0, 0], head: [10, 0, 0] }, 'smooth'], [0.75, {}, 'smooth']], S),
  root: [[0, [0, 0, 0]], [0.06, [0, -0.04, -0.22], 'snap'], [0.22, [0, -0.03, -0.3]], [0.4, [0, -0.02, -0.3]], [0.75, [0, 0, 0], 'smooth']],
  events: [[0.0, 'hurt']],
  shake: [[0.0, 0.35]], flash: [0.0, 0.18],
};

// ------------------------------------------------------------------------------------------------ wave (left arm + upper body lean, can walk)
// Solved by forward kinematics on the measured joints (hand beside the head and in front of it, forearm upright,
// palm forward). Signs flip for a raised arm: X < 0 swings a RAISED arm backward, so guessing put the hand behind the head.
const WAVE_UP = { leftShoulder: [0, 0, 14], leftUpperArm: [45, -50, 45], leftLowerArm: [-60, -20, 60], leftHand: [0, 0, 0], head: [-6, 14, -10], neck: [0, 6, -4], chest: [0, 10, -6],
  leftIndexProximal: [0, 0, 0], leftMiddleProximal: [0, 0, 0], leftRingProximal: [0, 0, 0], leftLittleProximal: [0, 0, 0],
  leftIndexIntermediate: [0, 0, 0], leftMiddleIntermediate: [0, 0, 0], leftRingIntermediate: [0, 0, 0], leftLittleIntermediate: [0, 0, 0] };
const waveA = { ...WAVE_UP, leftLowerArm: [-60, -20, 42], leftHand: [0, 0, -18] }, waveB = { ...WAVE_UP, leftLowerArm: [-60, -20, 78], leftHand: [0, 0, 18] };
const wave = {
  duration: 1.7, mask: 'leftArm', fadeIn: 0.08, fadeOut: 0.2,
  keys: timeline([[0, {}], [0.16, WAVE_UP, 'snap'], [0.32, waveA], [0.48, waveB], [0.64, waveA], [0.8, waveB], [0.96, waveA], [1.12, waveB], [1.7, {}, 'smooth']], S),
  events: [[0.12, 'wave']],
};

// ------------------------------------------------------------------------------------------------ bow: crisp down, hold, crisp up
const BOW = {
  hips: [10, 0, 0], spine: [26, 0, 0], chest: [18, 0, 0], upperChest: [8, 0, 0], neck: [10, 0, 0], head: [14, 0, 0],
  leftUpperArm: [-34, 0, -54], leftLowerArm: [0, -118, 0], leftHand: [0, 0, 12],
  rightUpperArm: [16, 0, 70],
  leftUpperLeg: [-8, 0, 0], rightUpperLeg: [-8, 0, 0], leftLowerLeg: [10, 0, 0], rightLowerLeg: [10, 0, 0], leftFoot: [-2, 0, 0], rightFoot: [-2, 0, 0],
};
const bow = {
  duration: 1.35, lockMove: true, fadeIn: 0.06, fadeOut: 0.16,
  keys: timeline([[0, {}], [0.12, { leftUpperArm: BOW.leftUpperArm, leftLowerArm: BOW.leftLowerArm, chest: [-4, 0, 0] }, 'out'], [0.32, BOW, 'snap'], [0.85, BOW], [1.1, {}, 'out'], [1.35, {}]], S),
  root: [[0, [0, 0, 0]], [0.32, [0, -0.02, -0.04], 'snap'], [0.85, [0, -0.02, -0.04]], [1.1, [0, 0.01, 0], 'out'], [1.35, [0, 0, 0]]],
  events: [[0.28, 'bow']],
};

// ------------------------------------------------------------------------------------------------ sit (state; loop while seated)
const SIT = {
  hips: [-10, 0, 0], spine: [14, 0, 0], chest: [6, 0, 0], head: [4, 10, 0],
  leftUpperLeg: [-96, 0, -14], rightUpperLeg: [-96, 0, 14], leftLowerLeg: [118, 0, 0], rightLowerLeg: [118, 0, 0],
  leftFoot: [-100, 0, 0], rightFoot: [-100, 0, 0], leftToes: [62, 0, 0], rightToes: [62, 0, 0],
  leftUpperArm: [-40, 0, -64], leftLowerArm: [0, -30, 0],
  rightUpperArm: [-30, 0, 66], rightLowerArm: [40, 30, 0],
};
const sit = {
  duration: 4, loop: true,
  keys: { ...hold(withStand(SIT)), chest: [[0, [6, 0, 0]], [1.8, [4, 0, 0]], [4, [6, 0, 0]]], head: [[0, [4, 10, 0]], [2, [2, -6, 0]], [4, [4, 10, 0]]] },
  root: [[0, [0, -0.5, -0.06]]],
};

export const CLIPS = { idle, walk, run, jumpStart, jumpRise, jumpFall, land, cast, strike, hurt, wave, bow, sit };
// buttons on the HUD: [clip, label, key]
export const ACTIONS = [
  ['jump', 'Jump', 'Space'], ['cast', 'Cast', '1'], ['strike', 'Strike', '2'], ['hurt', 'Get hit', '3'],
  ['wave', 'Wave', '4'], ['bow', 'Bow', '5'], ['sit', 'Sit / stand', '6'],
];
export { mirrorPose };
