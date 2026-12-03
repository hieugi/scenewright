// Copied unchanged from plugin/scenewright/skills/scenewright-animation/templates/motion-feel.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// motion-feel.js — pure motion helpers for game feel, no Three.js, testable in Node (tests/motion-feel.test.mjs).
// Template of scenewright-animation. Guides: references/game-feel.md §4–6, secondary.md §5, runtime.md §6–8.
//   - distance-driven gait phase with footstep events (no foot sliding) and ease-to-stance on stop
//   - two-regime hinge spring (soft rise, latched stiff settle with air drag + dry friction, fall with one bounce)
//   - CSS linear() easing sampled from any 0..1 curve (the same spring in page UI)
//   - 2-axis pendulum for hanging props driven by body acceleration, settle spring (rock on stop)
//   - time-scale stack (hit-stop, slow-mo: lowest active scale wins, eased ends)
//   - quaternion blending with hemisphere memory (no one-frame flips)
// The hinge-spring regimes and the distance-driven gait follow papercraft / papertrails (MIT, (c) 2026 Shikhar);
// constants are theirs, the code is a fresh implementation.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- gait phase from distance
// Phase advances by the distance actually moved (after collision), never by time: a blocked character stops its feet.
// One step = π of phase; a footstep fires each time the phase crosses a multiple of π.
export function makeGait() { return { phase: 0, stepCount: 0 }; }
export function gaitAdvance(g, moved, stepLength) {
  const p0 = g.phase, p1 = p0 + Math.max(0, moved) / stepLength * Math.PI;
  const k0 = Math.floor(p0 / Math.PI + 1e-9), k1 = Math.floor(p1 / Math.PI + 1e-9);
  const steps = [];
  for (let k = k0 + 1; k <= k1; k++) { steps.push(k % 2 ? 'R' : 'L'); g.stepCount++; }
  g.phase = p1;
  return steps;
}
// When the character stops: ease the phase to the nearest stance (multiple of π) without firing a footstep.
export function gaitSettle(g, dt, rate = 14) {
  const target = Math.round(g.phase / Math.PI) * Math.PI;
  g.phase += (target - g.phase) * (1 - Math.exp(-rate * dt));
  return g.phase;
}
// Stance leg angle linear in distance (the planted foot moves exactly with the ground), swing leg smoothstepped.
export function gaitLegs(phase, amp = 34) {
  const u = (phase / Math.PI) % 2, s = u < 1 ? u : u - 1;          // 0..1 inside the current step
  const stance = amp * (1 - 2 * s);                                // +amp → −amp linearly
  const sw = s * s * (3 - 2 * s), swing = -amp * (1 - 2 * sw);     // −amp → +amp, eased
  return u < 1 ? { L: stance, R: swing } : { L: swing, R: stance };
}

// ---------------------------------------------------------------- hinge spring (papercraft motion.md §2)
// Angle in radians, 0 = flat, `up` = upright. Regimes:
//   rise    soft spring k = 62·fs², c = 5·fs toward `up`; arrives with speed
//   latched once it passes upright: stiff 4.5 Hz spring, light damping, air drag 3.5·|v|·v, dry friction 2.2 → the
//           quiver ends after 2–3 cycles (overshoot 8–15 %, still by ~1 s)
//   fall    k = 10 toward 0 plus a constant pull, one bounce on the page (restitution 0.25), then stick
// Integrated in fixed 1/240 s semi-implicit steps, so the motion is identical at any frame rate.
export function makeHinge(angle = 0) { return { a: angle, v: 0, mode: angle > 0 ? 'latched' : 'rest', acc: 0 }; }
export function hingeRaise(h) { if (h.mode === 'rest' || h.mode === 'fall') h.mode = 'rise'; return h; }
export function hingeFold(h) { if (h.mode !== 'rest') h.mode = 'fall'; return h; }
export function hingeStep(h, dt, { up = Math.PI / 2, fs = 1, latchHz = 4.5, latchZeta = 0.04, drag = 3.5, friction = 2.2,
  fallK = 10, pull = 6, restitution = 0.25 } = {}) {
  const H = 1 / 240; h.acc += dt;
  while (h.acc >= H) {
    h.acc -= H;
    let f = 0;
    if (h.mode === 'rise') {
      f = 62 * fs * fs * (up - h.a) - 5 * fs * h.v;
      if (h.a >= up) h.mode = 'latched';
    }
    if (h.mode === 'latched') {
      const w = 2 * Math.PI * latchHz;
      f = w * w * (up - h.a) - 2 * latchZeta * w * h.v - drag * Math.abs(h.v) * h.v - friction * h.v / (Math.abs(h.v) + 0.05);
    } else if (h.mode === 'fall') {
      f = -fallK * h.a - pull;
    }
    if (h.mode === 'rest') { h.v = 0; continue; }
    h.v += f * H; h.a += h.v * H;
    if (h.mode === 'fall' && h.a <= 0) {
      h.a = 0; h.v = -h.v * restitution; h.bounces = (h.bounces || 0) + 1;
      if (h.v < 0.3 || h.bounces > 1) { h.v = 0; h.mode = 'rest'; h.bounces = 0; }   // one bounce, then stick
    }
  }
  return h.a;
}

// ---------------------------------------------------------------- CSS linear() easing
// Sample any curve f(t), t in 0..1 (it may overshoot 1), into a CSS `linear()` timing function, e.g. a hinge rise
// normalised by `up`. 24–40 points are plenty for 0.3–1 s transitions.
export function cssLinear(f, n = 32) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(+f(i / n).toFixed(4));
  return `linear(${pts.join(', ')})`;
}
// A normalised hinge rise over `dur` seconds as a 0..1 (+overshoot) curve, for cssLinear.
export function hingeCurve(dur = 1, opts) {
  const up = (opts && opts.up) || Math.PI / 2;
  return t => { const h = hingeRaise(makeHinge(0)); hingeStep(h, t * dur, opts); return h.a / up; };
}

// ---------------------------------------------------------------- settle spring and hanging pendulum
// Under-damped spring for a lean that rocks back when the character stops (3.4 Hz, ζ 0.75 → ~30 % rock-back is from
// the target jump; use ζ 0.5–0.8). Substepped at 120 Hz.
export function makeSettle() { return { x: 0, v: 0 }; }
export function settleStep(s, target, dt, hz = 3.4, zeta = 0.75) {
  const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * zeta * w * s.v) * h; s.x += s.v * h; }
  return s.x;
}
// Two-axis pendulum (lantern, bag, sword on a belt): angles in radians about the character's X (pitch) and Z (roll).
// Driven by the body's horizontal acceleration in character space (forward az, left ax); a footstep adds a kick.
export function makePendulum() { return { x: 0, z: 0, vx: 0, vz: 0 }; }
export function pendulumStep(p, acc, dt, { hz = 1.5, zeta = 0.22, gain = 0.03, max = 28 * Math.PI / 180 } = {}) {
  const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) {
    p.vx += (-w * w * p.x - 2 * zeta * w * p.vx + gain * (acc.z || 0) * w) * h;
    p.vz += (-w * w * p.z - 2 * zeta * w * p.vz - gain * (acc.x || 0) * w) * h;
    p.x = clamp(p.x + p.vx * h, -max, max); p.z = clamp(p.z + p.vz * h, -max, max);
  }
  return p;
}
// A footstep kick of about `rad` swing amplitude (5° default), mostly forward-back, a little to the stepping side.
export function pendulumKick(p, rad = 5 * Math.PI / 180, side = 1, hz = 1.5) {
  const w = 2 * Math.PI * hz; p.vx += rad * w; p.vz += side * 0.5 * rad * w; return p;
}

// ---------------------------------------------------------------- time-scale stack (hit-stop, slow-mo)
// Several systems ask for slow time at once (a hit-stop during a dodge slow-mo): the LOWEST active scale wins, each
// request eases in/out so the world never steps. Feed `real dt` and use `dt * scale` for the game and animation.
export class TimeScaleStack {
  constructor() { this.reqs = []; this.t = 0; }
  push(scale, dur, easeIn = 0, easeOut = 0) { this.reqs.push({ scale, t0: this.t, dur, easeIn, easeOut }); }
  // graded hit-stop presets (game-feel.md §2): light / heavy / finisher
  hitStop(kind = 'light') { const p = { light: [0.15, 0.035], heavy: [0.08, 0.065], finisher: [0.05, 0.12] }[kind]; this.push(p[0], p[1]); }
  step(realDt) {
    this.t += realDt;
    this.reqs = this.reqs.filter(r => this.t - r.t0 < r.dur + r.easeOut);
    let s = 1;
    for (const r of this.reqs) {
      const u = this.t - r.t0;
      let k = 1;
      if (r.easeIn > 0 && u < r.easeIn) k = u / r.easeIn;
      else if (u > r.dur && r.easeOut > 0) k = 1 - (u - r.dur) / r.easeOut;
      s = Math.min(s, 1 + (r.scale - 1) * clamp(k, 0, 1));
    }
    return s;
  }
}

// ---------------------------------------------------------------- quaternion blending with hemisphere memory
// q and −q are the same rotation; a blend that picks the sign per frame can flip a joint by ~180° in one frame when
// the inputs cross the hemisphere boundary. Align every input to the PREVIOUS output before blending.
export function qAlign(ref, q) { return (ref[0] * q[0] + ref[1] * q[1] + ref[2] * q[2] + ref[3] * q[3]) < 0 ? q.map(v => -v) : q; }
export function qBlendStable(qs, ws, prev) {
  const ref = prev || qs[0], out = [0, 0, 0, 0];
  qs.forEach((q, i) => { const a = qAlign(ref, q); for (let k = 0; k < 4; k++) out[k] += a[k] * ws[i]; });
  const l = Math.hypot(...out) || 1; return out.map(v => v / l);
}
