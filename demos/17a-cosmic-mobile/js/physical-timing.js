// physical-timing.js — how fast things of a given size swing, bob and sway, for scenewright-procedural and
// scenewright-animation. Runs in Node and browsers, no dependencies. Tested in tests/physical-timing.test.mjs.
// Copied from scenewright-procedural templates/physical-timing.js.
//
// Why: a fixed "1.5 Hz" for every hanging thing makes a long-string star and a short-string moon swing together, and
// the eye reads the scene as fake or as a toy at the wrong scale. Real timing follows size: a pendulum's period grows
// with the square root of its length, a deep-water wave's with the square root of its wavelength, and a slender
// trunk or pole sways slower the taller it is. Use these to pick frequencies from the sizes in the scene, then check the
// running scene with measureOscillation() rather than by eye.
//
// Contains: frequencies from size (simple and physical pendulum, deep- and finite-depth water waves, cantilever sway,
// a power-law scale helper), a damped oscillator in closed form (any t, any order: renders and loops deterministically),
// a sub-stepped spring for driven motion, and a measurement of frequency and damping from sampled motion.
//
// The idea of measuring frequency and damping in tests, and of letting size choose the timing, comes from
// video-to-physics (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-physics); the formulas are textbook
// mechanics and the code is written for scenewright.

export const G = 9.81; // m/s²
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------------------------------------------
// Frequency from size (Hz). Small-angle values: above ~20° a real pendulum runs a little slower (+0.8 % at 20°).
// ---------------------------------------------------------------------------------------------------------------

/** Point mass on a massless string of `length` m: f = √(g/L) / 2π. 11 cm ≈ 1.5 Hz, 1 m ≈ 0.5 Hz. */
export function pendulumHz(length, g = G) {
  if (!(length > 0)) throw new RangeError('pendulumHz: length must be > 0');
  return Math.sqrt(g / length) / TAU;
}

/**
 * Ball of `radius` hanging with its centre `length` m below the pivot (string + radius): f = √(g·d / (d² + 0.4 r²)) / 2π.
 * Slightly slower than pendulumHz(length); matters when the ball is large next to its string (a planet on a short cord).
 */
export function hangingBallHz(length, radius, g = G) {
  if (!(length > 0) || !(radius >= 0)) throw new RangeError('hangingBallHz: length > 0, radius >= 0');
  return Math.sqrt((g * length) / (length * length + 0.4 * radius * radius)) / TAU;
}

/** Uniform rod or bar of `length` m swinging from one end: f = √(3g / 2L) / 2π. */
export function rodPendulumHz(length, g = G) {
  if (!(length > 0)) throw new RangeError('rodPendulumHz: length must be > 0');
  return Math.sqrt((3 * g) / (2 * length)) / TAU;
}

/** Deep-water wave (depth > half the wavelength): ω² = g·k, so period = √(2π·λ / g). Returns Hz. */
export function deepWaveHz(wavelength, g = G) {
  if (!(wavelength > 0)) throw new RangeError('deepWaveHz: wavelength must be > 0');
  return Math.sqrt(g * (TAU / wavelength)) / TAU;
}

/** Any depth: ω² = g·k·tanh(k·h). Shallow water slows waves (they bunch up near the shore). Returns Hz. */
export function waveHz(wavelength, depth, g = G) {
  if (!(wavelength > 0) || !(depth > 0)) throw new RangeError('waveHz: wavelength and depth must be > 0');
  const k = TAU / wavelength;
  return Math.sqrt(g * k * Math.tanh(k * depth)) / TAU;
}

/** Phase speed of a wave in m/s (ω / k): use it to move crests so they travel at the speed their size implies. */
export function waveSpeed(wavelength, depth = Infinity, g = G) {
  const hz = Number.isFinite(depth) ? waveHz(wavelength, depth, g) : deepWaveHz(wavelength, g);
  return hz * wavelength;
}

/**
 * First sway mode of a solid round pole or trunk fixed at the base (Euler–Bernoulli cantilever):
 * f = (1.875² / 2π) · (d/4) · √(E/ρ) / L². `stiffness` = √(E/ρ) in m/s (green wood ~3000–3500, steel ~5000).
 * A crown or a weight at the top lowers it further, so treat this as the upper bound of a bare trunk. Geometrically
 * similar trees (diameter ∝ height) sway ∝ 1/height: twice as tall, half the frequency.
 */
export function cantileverHz(length, diameter, stiffness = 3300) {
  if (!(length > 0) || !(diameter > 0) || !(stiffness > 0)) throw new RangeError('cantileverHz: positive values only');
  return ((1.875 * 1.875) / TAU) * (diameter / 4) * stiffness / (length * length);
}

/**
 * Scale a frequency measured or chosen at one size to another: f = f0 · (size / size0)^exponent.
 * exponent −0.5 for pendulums and deep waves, −1 for geometrically similar trees and poles.
 */
export function scaleHz(f0, size0, size, exponent) {
  if (!(f0 > 0) || !(size0 > 0) || !(size > 0)) throw new RangeError('scaleHz: positive values only');
  return f0 * Math.pow(size / size0, exponent);
}

// ---------------------------------------------------------------------------------------------------------------
// Damped oscillator
// ---------------------------------------------------------------------------------------------------------------

/**
 * Free motion of a damped oscillator released at x0 with velocity v0, at time t (closed form, no state).
 * `hz` is the undamped natural frequency, `zeta` the damping ratio (0 = never stops, 1 = critical, no overshoot).
 * Returns the displacement. Deterministic: the same t gives the same pose, for rendering any frame in any order.
 */
export function dampedFree(t, hz, zeta, x0 = 1, v0 = 0) {
  if (!(hz > 0) || !(zeta >= 0)) throw new RangeError('dampedFree: hz > 0, zeta >= 0');
  if (t <= 0) return x0;
  const w = TAU * hz;
  if (zeta < 1) {
    const wd = w * Math.sqrt(1 - zeta * zeta);
    return Math.exp(-zeta * w * t) * (x0 * Math.cos(wd * t) + ((v0 + zeta * w * x0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return Math.exp(-w * t) * (x0 + (v0 + w * x0) * t);
  const s = w * Math.sqrt(zeta * zeta - 1), r1 = -zeta * w + s, r2 = -zeta * w - s;
  const c2 = (v0 - r1 * x0) / (r2 - r1), c1 = x0 - c2;
  return c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
}

/** Frequency the eye sees on a damped swing (slower than `hz`): hz·√(1 − ζ²). */
export function dampedHz(hz, zeta) {
  return zeta < 1 ? hz * Math.sqrt(1 - zeta * zeta) : 0;
}

/** Seconds until a free swing decays to `fraction` of its start (envelope e^(−ζωt)). Use it to plan a settle shot. */
export function settleTime(hz, zeta, fraction = 0.05) {
  if (!(zeta > 0)) return Infinity;
  return -Math.log(fraction) / (zeta * TAU * hz);
}

/**
 * Driven spring for motion pushed by input (wind from the pointer, a carrier's acceleration): x'' = ω²(target − x)
 * − 2ζω·x' + force. Sub-steps at `subHz` (120 by default) so the result is the same at 30, 60 or 144 fps.
 * State { x, v } is changed in place and returned.
 */
export function springStep(state, target, dt, { hz, zeta, force = 0, subHz = 120 }) {
  if (!(hz > 0)) throw new RangeError('springStep: hz must be > 0');
  const w = TAU * hz, n = Math.max(1, Math.ceil(dt * subHz)), h = dt / n;
  for (let i = 0; i < n; i++) {
    state.v += (w * w * (target - state.x) - 2 * zeta * w * state.v + force) * h; // semi-implicit Euler
    state.x += state.v * h;
  }
  return state;
}

// ---------------------------------------------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------------------------------------------

/**
 * Frequency and damping of a sampled oscillation (samples at a fixed step `dt` seconds, rest value `rest`).
 * Frequency from the mean spacing of interpolated upward zero crossings; damping from the log decrement between
 * successive peaks, δ = ln(p_i / p_i+1), ζ = δ / √(4π² + δ²). Returns { hz, zeta, cycles } (hz is the damped
 * frequency the eye sees; compare with dampedHz()). Needs at least two full cycles; returns null otherwise.
 */
export function measureOscillation(samples, dt, rest = 0) {
  const x = Array.from(samples, (v) => v - rest), ups = [], peaks = [];
  for (let i = 1; i < x.length; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) ups.push((i - 1 + -x[i - 1] / (x[i] - x[i - 1])) * dt);
  }
  for (let i = 1; i < x.length - 1; i++) if (x[i] > 0 && x[i] >= x[i - 1] && x[i] > x[i + 1]) peaks.push(x[i]);
  if (ups.length < 3) return null;
  const hz = (ups.length - 1) / (ups[ups.length - 1] - ups[0]);
  let zeta = 0;
  if (peaks.length >= 2) {
    const n = peaks.length - 1, delta = Math.log(peaks[0] / peaks[n]) / n;
    zeta = delta / Math.sqrt(4 * Math.PI * Math.PI + delta * delta);
  }
  return { hz, zeta, cycles: ups.length - 1 };
}
