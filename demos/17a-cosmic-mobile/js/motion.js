// motion.js — layout of the mobile (sizes in metres) and its motion as pure functions of the scene time t, the props
// and the input so far. No Three.js, no clock: the same t always gives the same pose, in any order.
//
// Timing from size (physical-timing.js): every piece is a ball on a string, so it swings at hangingBallHz(L, r) for
// its own effective length L (string + radius) and radius r; every bar is a torsion pendulum with a declared natural
// frequency and damping ratio, released with a twist at t = 0 and settling in closed form (dampedFree).
import { hangingBallHz, dampedFree, springStep } from './physical-timing.js';

const TAU = Math.PI * 2;

/** Props: default and range. Values outside the range are clamped; unknown palettes fall back to the default. */
export const PROP_SPEC = {
  wind: { def: 0.35, min: 0, max: 1 },
  spin: { def: 0.4, min: 0, max: 1 },
  palette: { def: 'warm', values: ['warm', 'dusk'] },
  pieces: { def: 7, min: 5, max: 9 },
};

export function normalizeProps(p = {}, base = null) {
  const out = { ...(base || Object.fromEntries(Object.entries(PROP_SPEC).map(([k, s]) => [k, s.def]))) };
  for (const [k, s] of Object.entries(PROP_SPEC)) {
    if (p[k] === undefined || p[k] === null || p[k] === '') continue;
    if (s.values) { out[k] = s.values.includes(String(p[k])) ? String(p[k]) : s.def; continue; }
    const v = Number(p[k]);
    if (!Number.isFinite(v)) continue;
    out[k] = Math.min(s.max, Math.max(s.min, k === 'pieces' ? Math.round(v) : v));
  }
  return out;
}

// Bars: `at` = x of the hanging point on the parent bar, `hang` = string from that point to this bar,
// `half` = half length. hz / zeta: declared torsion frequency and damping ratio; twist0: release twist (rad) at t = 0;
// yaw0: rest orientation; drift: share of the slow turn driven by the `spin` prop (sign = direction).
export const BARS = [
  { id: 'top', name: 'bar-top', parent: null, at: 0, hang: 0.28, half: 0.29, hz: 0.24, zeta: 0.12, twist0: -0.75, yaw0: 0.0, drift: 1 },
  { id: 'a', name: 'bar-left', parent: 'top', at: -0.21, hang: 0.31, half: 0.145, hz: 0.3, zeta: 0.1, twist0: 0.6, yaw0: 0.55, drift: -0.7 },
  { id: 'b', name: 'bar-right', parent: 'top', at: 0.27, hang: 0.42, half: 0.125, hz: 0.27, zeta: 0.11, twist0: -0.65, yaw0: -0.95, drift: 0.8 },
];

// Pieces in the order the `pieces` prop adds them (5 = first five). string: cotton string length (m); r: radius of
// the piece (m), the size the pendulum formula uses. Effective length L = string + r (pivot to centre). `at` is the
// x of the knot on its bar, measured from the middle of the rod; the bar itself hangs from its balance point (below).
// Radii vary (0.7-1.4x) and there are two star sizes, so the pieces read as a made set rather than copies.
export const PIECES = [
  { id: 'moon', name: 'piece-cream-moon', kind: 'moon', felt: 'moon', bar: 'top', at: -0.13, string: 0.06, r: 0.085 },
  { id: 'coral', name: 'piece-coral-planet', kind: 'planet', felt: 'coral', ring: 'cream', seams: 1, bar: 'a', at: -0.13, string: 0.21, r: 0.068 },
  { id: 'mint', name: 'piece-mint-planet', kind: 'planet', felt: 'mint', seams: 2, bar: 'b', at: 0.1, string: 0.27, r: 0.058 },
  { id: 'star-a', name: 'piece-star-large', kind: 'star', bar: 'a', at: 0.14, string: 0.34, r: 0.05 },
  { id: 'apricot', name: 'piece-apricot-planet', kind: 'planet', felt: 'apricot', seams: 1, bar: 'b', at: -0.09, string: 0.15, r: 0.042 },
  { id: 'lilac', name: 'piece-lilac-planet', kind: 'planet', felt: 'lilac', seams: 3, bar: 'top', at: 0.13, string: 0.04, r: 0.036 },
  { id: 'star-b', name: 'piece-star-long', kind: 'star', bar: 'a', at: 0.05, string: 0.52, r: 0.032 },
  { id: 'sky', name: 'piece-sky-planet', kind: 'planet', felt: 'sky', seams: 2, bar: 'b', at: -0.01, string: 0.44, r: 0.05 },
  { id: 'star-d', name: 'piece-star-centre', kind: 'star', bar: 'top', at: 0.05, string: 0.6, r: 0.05 },
];
PIECES.forEach((p, i) => {
  p.index = i;
  p.L = p.string + p.r;
  p.hz = hangingBallHz(p.L, p.r);
  p.phase = fract(i * 0.6180339887 + 0.13) * TAU; // golden-ratio phases: no two pieces start in step
  p.yaw0 = fract(i * 0.3819660113 + 0.41) * TAU;
});

// ---------------------------------------------------------------------------------------------------------------
// Balance: every bar hangs from the point where the weights on it balance (arm lengths inverse to the weights), as a
// maker adjusts a real mobile until each bar is level. Masses from size and material (felt skin + stuffing, solid
// painted wood), so a big ringed planet at one end is balanced by a shorter arm, not by magic.
// ---------------------------------------------------------------------------------------------------------------

export const BAR_R = 0.0062, BEAD_R = 0.0095;
const FELT_SKIN = 0.25, STUFFING = 25, WOOD_DENSITY = 600; // kg/m^2, kg/m^3, kg/m^3
const STAR_THICK = 0.012, MOON_THICK = 0.026;

/** Area (m^2) of the crescent of mobile.js (circle R minus circle 0.84R offset by (0.48R, 0.1R)), by sampling. */
export function crescentArea(R) {
  const n = 80, c2x = R * 0.48, c2y = R * 0.1, R2 = R * 0.84;
  let inside = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = (-1 + (2 * (i + 0.5)) / n) * R, y = (-1 + (2 * (j + 0.5)) / n) * R;
    if (x * x + y * y < R * R && (x - c2x) ** 2 + (y - c2y) ** 2 >= R2 * R2) inside++;
  }
  return (inside / (n * n)) * 4 * R * R;
}

/** Mass (kg) of one piece from its size and material. */
export function pieceMass(p) {
  if (p.kind === 'star') return 1.38 * p.r * p.r * STAR_THICK * WOOD_DENSITY; // five-point star, inner radius 0.47 R
  if (p.kind === 'moon') { const A = crescentArea(p.r); return A * MOON_THICK * STUFFING + 2 * A * FELT_SKIN; }
  const ball = FELT_SKIN * 4 * Math.PI * p.r * p.r + STUFFING * (4 / 3) * Math.PI * p.r ** 3;
  return p.ring ? ball * 1.3 : ball;
}

const rodMass = (b) => WOOD_DENSITY * (Math.PI * BAR_R * BAR_R * 2 * b.half + 2 * (4 / 3) * Math.PI * BEAD_R ** 3);
const pivotCache = new Map();
/**
 * Balance point of every bar for the first `count` pieces: { pivot: { id: x }, mass: { id: kg } }, x measured from the
 * middle of the rod. Bottom-up: a sub-bar's whole load hangs at its `at` on the parent.
 */
export function barPivots(count) {
  if (pivotCache.has(count)) return pivotCache.get(count);
  const pivot = {}, mass = {};
  const solve = (b) => {
    let m = rodMass(b), mx = 0;
    for (const c of BARS) if (c.parent === b.id) { const mc = solve(c); m += mc; mx += mc * c.at; }
    for (const p of PIECES.slice(0, count)) if (p.bar === b.id) { const mp = pieceMass(p); m += mp; mx += mp * p.at; }
    pivot[b.id] = mx / m; mass[b.id] = m;
    return m;
  };
  solve(BARS[0]);
  const out = { pivot, mass };
  pivotCache.set(count, out);
  return out;
}

/** Pieces shown for a given `pieces` prop. */
export const activePieces = (props) => PIECES.slice(0, props.pieces);

/** Pose shown under prefers-reduced-motion: the moon and both default stars face the camera, the pieces spread out. */
export const REDUCED_T = 8;

// The top string runs up out of the frame to the ceiling (y of its far end).
export const CEILING_Y = 3;

// ---------------------------------------------------------------------------------------------------------------
// Ambient motion
// ---------------------------------------------------------------------------------------------------------------

/** Swing amplitude (rad) of the ambient room air: a little even at wind 0, up to ~5.7° at wind 1. */
export const swingAmp = (props) => 0.025 + 0.075 * props.wind;

/**
 * Ambient swing of one piece at time t: { side, depth } angles in rad (side = screen x, depth = towards the camera).
 * Both axes at the piece's own natural frequency (an isotropic pendulum traces an ellipse), a slow positive envelope
 * so it breathes; zero crossings stay at the natural frequency.
 */
export function pieceSwing(p, t, props) {
  const w = TAU * p.hz, a = swingAmp(props) * (1 + 0.22 * Math.sin(TAU * 0.043 * t + p.phase * 3));
  return { side: a * Math.sin(w * t + p.phase), depth: 0.65 * a * Math.sin(w * t + p.phase + 1.3) };
}

/** Turn of a piece about its own string: slow spin from the prop plus a gentle string-torsion sway. */
export function pieceYaw(p, t, props) {
  return p.yaw0 + props.spin * 0.22 * t * (p.index % 2 ? -1 : 1) + 0.3 * Math.sin(TAU * 0.055 * t + p.phase);
}

/** Slow drift of a bar from the `spin` prop (rad): a straight-line term, removed by the decay check. */
export const barDrift = (b, t, props) => b.drift * props.spin * 0.05 * t;

/** Twist of a bar relative to its parent at t: rest + drift + the released twist decaying in closed form. */
export function barTwist(b, t, props) {
  return b.yaw0 + barDrift(b, t, props) + dampedFree(t, b.hz, b.zeta, b.twist0);
}

// ---------------------------------------------------------------------------------------------------------------
// Gust (driven motion): each piece is a driven spring at its own natural frequency.
// ---------------------------------------------------------------------------------------------------------------

const GUST_ZETA = 0.07;
const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** Static lean (rad) for a full-strength gust. */
export const gustGain = (props) => 0.08 + 0.1 * props.wind;

/** Scripted gust of `?reel=gust`: starts at t = 6 s, eases in over 1.5 s, eases out from 9.5 s. Drive in [0, 1]. */
export function reelDrive(t) {
  if (t <= 6) return 0;
  return smooth((t - 6) / 1.5) * (1 - smooth((t - 9.5) / 2.5));
}

/** One step of every piece's gust spring. `states[i] = { x, v }`; `drive` in about [-1.5, 1.5]. */
export function stepGust(states, dt, drive, props) {
  const k = gustGain(props);
  for (const p of PIECES) {
    const w = TAU * p.hz;
    springStep(states[p.index], 0, dt, { hz: p.hz, zeta: GUST_ZETA, force: w * w * k * drive });
  }
  return states;
}

export const newGustStates = () => PIECES.map(() => ({ x: 0, v: 0 }));

/**
 * Scripted gust as a function of t alone: fixed steps of 1/120 s from t = 0, linear between steps, cached so
 * forward playback is incremental. Same t, same answer, whatever was asked before.
 */
export function makeReelGust() {
  const H = 1 / 120;
  let n = 0, states = newGustStates(), key = '';
  const at = (props, steps) => {
    const k = `${props.wind}`;
    if (k !== key || steps < n) { key = k; n = 0; states = newGustStates(); }
    while (n < steps) { stepGust(states, H, reelDrive(n * H), props); n++; }
    return states.map((s) => s.x);
  };
  return (t, props) => {
    const f = Math.max(0, t) / H, i = Math.floor(f), u = f - i;
    const a = at(props, i), next = stepGust(states.map((s) => ({ ...s })), H, reelDrive(i * H), props);
    return a.map((x, j) => x + (next[j].x - x) * u);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Entrance (SCENE-BRIEF.md §5b): the mobile is lowered from the ceiling on its top string with its pieces wound up
// short; once it arrives, each piece drops on its own string and bounces on the stretch of the cotton. Pure functions
// of the intro time tau (= scene t; live, the scene clock starts when the scene is ready). Everything returns exactly
// to the rest pose by INTRO.end, and only lengths change (never the swing angles), so the measured physics holds.
// ---------------------------------------------------------------------------------------------------------------

export const INTRO = {
  lower: 1.35, ease: 0.8,           // seconds to lower the frame; 0.8 = how much of the speed is gone on arrival
  catchHz: 1.4, catchZeta: 0.32,    // the whole mobile bobbing on the top string once the hand stops
  wound: 0.02,                      // string left between bar and piece while wound up (m)
  dropAt: 0.95, stagger: 0.12,      // first piece lets go before the frame has quite arrived; then one every 0.12 s
  stringHz: 3.2, stringZeta: 0.2,   // vertical bounce of a piece on its stretched cotton string
  catchSpeed: 0.7,                  // m/s: the string takes the fall's speed down to this (the bounce stays small)
  unwind: 1.6,                      // rad: twist of a wound string, released as the piece drops
  end: 3.5,                         // from here the pose is the rest pose exactly
};
const fadeOut = (tau) => 1 - smooth((tau - (INTRO.end - 0.6)) / 0.6);

/** Height (m) the whole mobile is raised at intro time tau; `lift` = start height (out of frame). */
export function introLift(tau, lift) {
  if (!(tau < INTRO.end)) return 0;
  if (tau <= 0) return lift;
  const { lower, ease } = INTRO, u = tau / lower;
  if (u < 1) return lift * (1 - u) * (1 - ease * u);           // decelerating, still moving down on arrival
  const vEnd = lift * (1 - ease) / lower;                        // m/s downward at arrival
  return dampedFree(tau - lower, INTRO.catchHz, INTRO.catchZeta, 0, -vEnd) * fadeOut(tau);
}

/** Order in which the pieces let go (left to right as they hang at rest is not stable under the twist; use index). */
const dropStart = (p) => INTRO.dropAt + INTRO.stagger * p.index;

/** Effective length (pivot to centre, m) of piece p at intro time tau; p.L at rest. */
export function introLength(p, tau) {
  if (!(tau < INTRO.end)) return p.L;
  const l0 = Math.min(p.L, p.r + INTRO.wound), ts = dropStart(p);
  if (tau <= ts) return l0;
  const fall = p.L - l0, tf = Math.sqrt((2 * fall) / G_INTRO), s = tau - ts;
  if (s < tf) return l0 + 0.5 * G_INTRO * s * s;                 // free fall down its own string
  const v = Math.min(G_INTRO * tf, INTRO.catchSpeed);
  return p.L + dampedFree(s - tf, INTRO.stringHz, INTRO.stringZeta, 0, v) * fadeOut(tau);
}

/** Extra turn (rad) of piece p about its string: the wound twist, released as it drops, settling to 0. */
export function introYaw(p, tau) {
  if (!(tau < INTRO.end)) return 0;
  const k = INTRO.unwind * (p.index % 2 ? -1 : 1), ts = dropStart(p);
  if (tau <= ts) return k;
  return dampedFree(tau - ts, 0.9, 0.35, k) * fadeOut(tau);
}
const G_INTRO = 9.81;

function fract(x) { return x - Math.floor(x); }
