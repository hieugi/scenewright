// Copied unchanged from plugin/scenewright/skills/scenewright-procedural/templates/follow-camera.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// Game follow camera, pure math (no Three.js): SmoothDamp, a still/soft/hard window per axis, delayed look-ahead with
// spring-lag compensation, FOV from speed, punch/kick springs, roll from yaw rate, and a sight assist that rotates
// around blockers instead of pulling in. Tested in tests/follow-camera.test.mjs. Guide: references/camera.md §10.
// The camera-window and lag-compensation ideas follow papertrails' follow camera (MIT, (c) 2026 Shikhar); the code is
// a fresh implementation.

// ---------------------------------------------------------------- SmoothDamp
// Critically damped spring toward `target`, closed-form approximation (Game Programming Gems 4, ch. 1.10).
// Never overshoots a fixed target; at steady speed v it trails by about v * smoothTime.
export function smoothDamp(cur, target, vel, smoothTime, dt, maxSpeed = Infinity) {
  const st = Math.max(1e-4, smoothTime), omega = 2 / st, x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = cur - target;
  const maxChange = maxSpeed * st;
  change = Math.max(-maxChange, Math.min(maxChange, change));
  const tgt = cur - change;
  const temp = (vel + omega * change) * dt;
  let nv = (vel - omega * temp) * exp;
  let out = tgt + (change + temp) * exp;
  // never overshoot when the target is reached
  if ((target - cur > 0) === (out > target)) { out = target; nv = 0; }
  return { value: out, vel: nv };
}

const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- window per axis
// How far the focus wants to move along one screen axis, given the subject's offset `o` from the focus.
// |o| <= still: nothing. Between still and hard: the excess is picked up smoothly. The hard edge is enforced separately.
export function windowPull(o, still, hard) {
  const a = Math.abs(o);
  if (a <= still) return 0;
  return Math.sign(o) * (a - still) * smoothstep(still, hard, a);
}

// ---------------------------------------------------------------- FollowCamera
// Works in a 2D ground frame (x = camera right, z = camera depth; y = up handled the same way).
// update(dt, subject{x,y,z}, velocity{x,y,z}) → focus {x,y,z}; place the camera relative to `focus`.
export const FOLLOW_DEFAULTS = {
  still: { x: 1.0, y: 0.4, z: 0.6 },     // world units (scale by the hero's height H for any scene)
  hard: { x: 2.2, y: 1.1, z: 1.4 },
  smoothTime: 0.28,                      // s, follow spring
  lookAhead: 1.0,                        // lead once moving steadily (world units)
  leadDelay: 0.5,                        // s of steady movement before leading (0.35–1.1 feels calm)
  leadSmooth: 0.6,                       // s, how fast the lead grows / shrinks
  minSpeed: 0.3,                         // below this the subject counts as standing
  steadyDot: 0.9,                        // direction change that resets "steady"
};

export class FollowCamera {
  constructor(start = { x: 0, y: 0, z: 0 }, opts = {}) {
    this.o = { ...FOLLOW_DEFAULTS, ...opts, still: { ...FOLLOW_DEFAULTS.still, ...opts.still }, hard: { ...FOLLOW_DEFAULTS.hard, ...opts.hard } };
    this.focus = { ...start };
    this.vel = { x: 0, y: 0, z: 0 };
    this.lead = { x: 0, z: 0 }; this.leadVel = { x: 0, z: 0 };
    this.steadyT = 0; this.lastDir = null;
  }
  update(dt, s, v = { x: 0, y: 0, z: 0 }) {
    const o = this.o, sp = Math.hypot(v.x, v.z);
    // steady-direction timer
    if (sp > o.minSpeed) {
      const d = { x: v.x / sp, z: v.z / sp };
      if (this.lastDir && d.x * this.lastDir.x + d.z * this.lastDir.z >= o.steadyDot) this.steadyT += dt; else this.steadyT = 0;
      this.lastDir = d;
    } else { this.steadyT = 0; this.lastDir = null; }
    // lead target: lookAhead plus the follow spring's own lag (v * smoothTime) so the on-screen lead is exact
    let lt = { x: 0, z: 0 };
    if (this.steadyT >= o.leadDelay && this.lastDir) {
      const amt = o.lookAhead + sp * o.smoothTime;
      lt = { x: this.lastDir.x * amt, z: this.lastDir.z * amt };
    }
    for (const k of ['x', 'z']) {
      const r = smoothDamp(this.lead[k], lt[k], this.leadVel[k], o.leadSmooth, dt); this.lead[k] = r.value; this.leadVel[k] = r.vel;
    }
    // goal = focus pulled by the window, plus the lead
    const goal = {};
    for (const k of ['x', 'y', 'z']) {
      const aim = s[k] + (k === 'y' ? 0 : this.lead[k]);
      goal[k] = this.focus[k] + windowPull(aim - this.focus[k], o.still[k], o.hard[k]);
    }
    for (const k of ['x', 'y', 'z']) {
      const r = smoothDamp(this.focus[k], goal[k], this.vel[k], o.smoothTime, dt); this.focus[k] = r.value; this.vel[k] = r.vel;
      // hard edge: the subject never leaves it
      const off = s[k] - this.focus[k];
      if (Math.abs(off) > o.hard[k]) this.focus[k] = s[k] - Math.sign(off) * o.hard[k];
    }
    return this.focus;
  }
}

// ---------------------------------------------------------------- FOV, punch, roll
// FOV widens with speed: base + extra * smoothstep(v0, v1, speed). Example: 58° + 13° between 12 and 44 m/s.
export function fovForSpeed(speed, base = 58, extra = 13, v0 = 12, v1 = 44) { return base + extra * smoothstep(v0, v1, speed); }

// Under-damped spring for punches and kicks (FOV punch on impact, pull-back on launch, a dip on landing).
// kick() adds velocity; the spring returns to 0 by itself. Defaults ≈ stiffness 140, damping 16.
export function makeSpring() { return { x: 0, v: 0 }; }
export function springKick(s, amount) { s.v += amount; return s; }
export function springStep(s, dt, k = 140, c = 16) {
  const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (-k * s.x - c * s.v) * h; s.x += s.v * h; }
  return s.x;
}

// Roll from yaw rate (rad/s): bank into turns, clamped.
export function rollFromYawRate(yawRate, k = 0.04, max = 0.09) { return clamp(-k * yawRate, -max, max); }

// ---------------------------------------------------------------- sight assist
// When the subject is hidden, ease the camera around the blocker instead of pulling in (keeps the framing).
// blockedCount(offset) → how many of the probe rays (e.g. thigh, chest, head) are blocked for a candidate offset.
// Offsets are tried gentlest first; changes need `blockTime` of being hidden, are kept `clearTime` after the view
// clears, and are re-chosen at most every `rechoose` s. Smooth the returned target with smoothDamp (≈ 0.8 s).
export const SIGHT_DEFAULTS = {
  probeHz: 10, blockedRays: 2, blockTime: 0.4, clearTime: 0.6, rechoose: 1.2,
  offsets: [ // radians: pitch up, yaw left/right; gentlest first, then a wider tier
    { pitch: 0.087, yaw: 0 }, { pitch: 0, yaw: 0.122 }, { pitch: 0, yaw: -0.122 },
    { pitch: 0.175, yaw: 0 }, { pitch: 0.087, yaw: 0.244 }, { pitch: 0.087, yaw: -0.244 },
    { pitch: 0.227, yaw: 0.318 }, { pitch: 0.227, yaw: -0.318 },
  ],
};

export class SightAssist {
  constructor(opts = {}) { this.o = { ...SIGHT_DEFAULTS, ...opts }; this.t = 0; this.acc = 0; this.hiddenT = 0; this.clearT = 0; this.sinceChoose = Infinity; this.target = { pitch: 0, yaw: 0 }; }
  update(dt, blockedCount) {
    const o = this.o; this.acc += dt; this.sinceChoose += dt;
    if (this.acc < 1 / o.probeHz) return this.target;
    const step = this.acc; this.acc = 0;
    const hiddenNow = blockedCount(this.target) >= o.blockedRays;
    const hiddenBase = blockedCount({ pitch: 0, yaw: 0 }) >= o.blockedRays;
    if (hiddenNow) { this.hiddenT += step; this.clearT = 0; } else { this.hiddenT = 0; }
    if (!hiddenBase) this.clearT += step; else this.clearT = 0;
    if (hiddenNow && this.hiddenT >= o.blockTime && this.sinceChoose >= o.rechoose) {
      const pick = o.offsets.find(c => blockedCount(c) < o.blockedRays);
      if (pick) { this.target = { ...pick }; this.sinceChoose = 0; }
    }
    // release once the plain view has been clear for a while
    if ((this.target.pitch || this.target.yaw) && this.clearT >= o.clearTime) { this.target = { pitch: 0, yaw: 0 }; this.sinceChoose = 0; }
    return this.target;
  }
}
