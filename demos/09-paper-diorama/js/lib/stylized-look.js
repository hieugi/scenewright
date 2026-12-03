// Copied unchanged from plugin/scenewright/skills/scenewright-lighting/templates/stylized-look.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// stylized-look.js — math and GLSL snippets for stylized lighting in scenewright-lighting. Runs in Node and browsers, no
// dependencies. Tested in tests/stylized-look.test.mjs.
//
// Contains: wrap diffuse and "shadow leak" (shadows tinted by the world instead of multiplied to black), shadow-ratio
// checks, an ACES fit and an inverse-tone solver (a background that lands on an exact hex after tone mapping and
// grading), a tilt-shift circle of confusion (miniature / diorama look), an analytic box filter for periodic patterns
// (window grids, bricks, stripes without moire), sub-pixel detail fade, and histogram-median auto exposure.
//
// Sources: wrap + leak + back-light terms and the tilt-shift CoC follow papertrails / papercraft (Shikhar, MIT,
// https://github.com/xikhar/papertrails, https://github.com/xikhar/papercraft); the rest is written for scenewright.
// Shader versions of the same functions are the *_GLSL strings at the end; keep both in sync.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sat = (x) => clamp(x, 0, 1);
const smoothstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------------------------
// Wrap diffuse and shadow leak
// ---------------------------------------------------------------------------------------------------------------

/** Soft terminator: N·L shifted by `wrap` and renormalised. wrap 0 = Lambert; 0.16–0.3 by day, ~0.4 at night. */
export function wrapDiffuse(nl, wrap = 0.3) {
  return sat((nl + wrap) / (1 + wrap));
}

/**
 * Key-light irradiance with a coloured shadow: in shadow (shadowLit = 0) the key fades toward `leak` instead of 0.
 * front: wrapDiffuse(); key, leak: linear RGB. Returns linear RGB.
 */
export function leakIrradiance(front, key, leak, shadowLit) {
  return [0, 1, 2].map((i) => front * key[i] * mix(leak[i], 1, sat(shadowLit)));
}

/** Thin-card back light: glows where the light comes from behind (nl < 0). amount ~0.3 by day, ~0.12 cool at night. */
export function backLight(nl, amount = 0.3) {
  return amount * sat((-nl + 0.1) / 1.1);
}

/**
 * Check shadow depth on a stylized frame. lit, broad, contact: mean luma of a lit patch, of a broad cast shadow next to
 * it and of a contact shadow at a foot (display values 0–1). Targets: broad 0.7–0.87 of lit, contact 0.6–0.7.
 * Returns { broadRatio, contactRatio, warnings: [...] }.
 */
export function shadowRatios({ lit, broad, contact }, { broadMin = 0.7, broadMax = 0.87, contactMin = 0.6, contactMax = 0.7 } = {}) {
  const warnings = [];
  const broadRatio = broad / Math.max(lit, 1e-6);
  const contactRatio = contact == null ? null : contact / Math.max(lit, 1e-6);
  if (broadRatio < broadMin) warnings.push(`broad shadow ${broadRatio.toFixed(2)} of lit < ${broadMin}: raise the leak or fill`);
  if (broadRatio > broadMax) warnings.push(`broad shadow ${broadRatio.toFixed(2)} of lit > ${broadMax}: shadows too faint, lower the leak`);
  if (contactRatio != null && contactRatio < contactMin) warnings.push(`contact ${contactRatio.toFixed(2)} < ${contactMin}: contact too dark`);
  if (contactRatio != null && contactRatio > contactMax) warnings.push(`contact ${contactRatio.toFixed(2)} > ${contactMax}: objects float, darken the contact`);
  return { broadRatio, contactRatio, warnings };
}

// ---------------------------------------------------------------------------------------------------------------
// Tone mapping and inverse tone
// ---------------------------------------------------------------------------------------------------------------

/** Narkowicz ACES fit, per channel, linear in → display-linear out. */
export function acesFit(x) {
  return sat((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
}
export const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** '#rrggbb' → [r, g, b] in 0–1 (sRGB encoded). */
export function hexToSrgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
}

/**
 * Find the linear scene colour that comes out as `targetSrgb` after the page's pipeline.
 * pipeline(linearRGB) → sRGB-encoded [0, 1] (exposure, tone map, grade, encode: whatever the page does).
 * Multiplicative fixed-point iteration per channel; converges for monotonic pipelines. Returns { linear, error }.
 * Use: a background, sky card or UI-matched surround that must equal a design hex under every grade.
 */
export function inverseTone(targetSrgb, pipeline, { iters = 60, start } = {}) {
  let x = start ? start.slice() : targetSrgb.map(srgbToLinear);
  for (let k = 0; k < iters; k++) {
    const y = pipeline(x);
    x = x.map((v, i) => {
      const want = srgbToLinear(clamp(targetSrgb[i], 1e-4, 1));
      const got = srgbToLinear(clamp(y[i], 1e-4, 1));
      return Math.max(1e-6, v * Math.pow(want / got, 0.9));
    });
  }
  const y = pipeline(x);
  const error = Math.max(...y.map((v, i) => Math.abs(v - targetSrgb[i])));
  return { linear: x, error };
}

// ---------------------------------------------------------------------------------------------------------------
// Tilt-shift circle of confusion
// ---------------------------------------------------------------------------------------------------------------

/** Depth term scale for a camera of vertical FOV fovY (rad) pitched down by pitch (rad): 1 / (fovY · cot(pitch)). */
export function tiltDepthScale(fovY, pitch) {
  return Math.tan(pitch) / fovY;
}

/**
 * Blur radius in px for one pixel. y: screen height 0 (bottom) – 1 (top); depth: view depth; focusY, focusDepth: the
 * focus line and the depth of the subject. Blur is 0 inside a band of half-width `band` (in frame heights), ramps over
 * `ramp`, max `maxPx` (at the frame's reference height of 1080 px; scale with the short side). The near side (below
 * the focus / closer) blurs `nearBoost` times sooner. mixDepth: 0 = screen only, 1 = depth only (0.8 default).
 */
export function tiltShiftCoC({ y, depth, focusY = 0.45, focusDepth = 1, kDepth = 1, band = 0.15, ramp = 0.3,
  maxPx = 14, nearBoost = 1.6, mixDepth = 0.8, refHeight = 1080, height = 1080 }) {
  const c = mix(y - focusY, ((depth - focusDepth) / focusDepth) * kDepth, mixDepth);
  const d = Math.abs(c) * (c < 0 ? nearBoost : 1);
  return smoothstep(band, band + ramp, d) * maxPx * (height / refHeight);
}

/** Taps for the gather pass by profile: light 14, showcase 24–40 (full-res showcase only). */
export const TILT_TAPS = { light: 14, showcase: 24, video: 40 };

// ---------------------------------------------------------------------------------------------------------------
// Analytic box filter for periodic patterns
// ---------------------------------------------------------------------------------------------------------------

/** Integral of a pulse train (1 for fract(x) < duty, period 1) from 0 to x. */
export function pulseIntegral(x, duty) {
  const f = Math.floor(x);
  return f * duty + Math.min(x - f, duty);
}

/**
 * Average of the pulse train over [x - w/2, x + w/2] (w = pixel footprint in pattern periods, i.e. fwidth(x)).
 * Exact at every distance: sharp when w ≪ 1, converges to `duty` (the true average) when w ≫ 1. No moire, no popping.
 */
export function periodicBox(x, w, duty = 0.5) {
  if (w < 1e-5) return x - Math.floor(x) < duty ? 1 : 0;
  return (pulseIntegral(x + w / 2, duty) - pulseIntegral(x - w / 2, duty)) / w;
}

/** Detail weight by on-screen size: 1 at sizePx ≥ full, 0 at ≤ none (e.g. a window under ~1.5 px → its average). */
export function subpixelFade(sizePx, none = 0.75, full = 1.5) {
  return smoothstep(none, full, sizePx);
}

// ---------------------------------------------------------------------------------------------------------------
// Auto exposure from a luminance histogram
// ---------------------------------------------------------------------------------------------------------------

/**
 * Exposure multiplier from linear luminance samples (e.g. 40×24 centre-weighted taps). Builds a log2 histogram of
 * `bins` bins over [minLog, maxLog], averages the band between the given percentiles (default 40–60 %, a robust
 * median), and compensates only `strength` of the way toward `key` (0.6: bright scenes stay brighter than dark ones).
 * weights: optional per-sample weights (centre weighting). Returns { exposure, median, ev }.
 */
export function histogramExposure(lum, { bins = 32, minLog = -10, maxLog = 6, band = [0.4, 0.6], key = 0.18, strength = 0.6, weights } = {}) {
  const h = new Float64Array(bins);
  let total = 0;
  for (let i = 0; i < lum.length; i++) {
    const w = weights ? weights[i] : 1;
    const l = Math.log2(Math.max(lum[i], 1e-9));
    const b = clamp(Math.floor(((l - minLog) / (maxLog - minLog)) * bins), 0, bins - 1);
    h[b] += w; total += w;
  }
  const lo = band[0] * total, hi = band[1] * total;
  let acc = 0, sum = 0, n = 0;
  for (let b = 0; b < bins; b++) {
    const a0 = acc, a1 = acc + h[b];
    const take = Math.max(0, Math.min(a1, hi) - Math.max(a0, lo));
    if (take > 0) { sum += take * (minLog + ((b + 0.5) / bins) * (maxLog - minLog)); n += take; }
    acc = a1;
  }
  const logMedian = n ? sum / n : Math.log2(key);
  const ev = (Math.log2(key) - logMedian) * strength;
  return { exposure: Math.pow(2, ev), median: Math.pow(2, logMedian), ev };
}

// ---------------------------------------------------------------------------------------------------------------
// GLSL versions
// ---------------------------------------------------------------------------------------------------------------

/** Wrap diffuse + leak + back light for a custom RE_Direct (Three.js onBeforeCompile). Uniforms: uWrap, uLeak, uBack, uBackTint. */
export const WRAP_LEAK_GLSL = /* glsl */ `
float wrapDiffuse(float nl, float wrap) { return clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0); }
// shadowLit: 1 lit, 0 in shadow (from the shadow map); the key fades toward uLeak instead of black
vec3 leakIrradiance(float nl, vec3 keyColor, float shadowLit, float backLit) {
  vec3 irr = wrapDiffuse(nl, uWrap) * keyColor * mix(uLeak, vec3(1.0), shadowLit);
  irr += clamp((-nl + 0.1) / 1.1, 0.0, 1.0) * uBack * uBackTint * keyColor * backLit; // thin cards glow from behind
  return irr;
}
`;

/** Tilt-shift CoC in px (same parameters as tiltShiftCoC). uv.y bottom = 0. Needs linear view depth. */
export const TILT_SHIFT_COC_GLSL = /* glsl */ `
uniform float uFocusY, uFocusDepth, uKDepth, uBand, uRamp, uMaxPx, uNearBoost, uMixDepth;
float tiltCoC(float y, float depth) {
  float c = mix(y - uFocusY, (depth - uFocusDepth) / uFocusDepth * uKDepth, uMixDepth);
  float d = abs(c) * (c < 0.0 ? uNearBoost : 1.0);
  return smoothstep(uBand, uBand + uRamp, d) * uMaxPx;
}
`;

/** Exact pixel-footprint average of a periodic pulse; use with w = fwidth(x). */
export const PERIODIC_BOX_GLSL = /* glsl */ `
float pulseInt(float x, float duty) { float f = floor(x); return f * duty + min(x - f, duty); }
float periodicBox(float x, float w, float duty) {
  w = max(w, 1e-4);
  return (pulseInt(x + 0.5 * w, duty) - pulseInt(x - 0.5 * w, duty)) / w;
}
// 2D grid of windows: periodicBox(p.x, fwidth(p.x), dutyX) * periodicBox(p.y, fwidth(p.y), dutyY)
`;

/** Interleaved gradient noise: per-pixel dither for screen-door fades and gather rotation. */
export const IGN_GLSL = /* glsl */ `
float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
`;
