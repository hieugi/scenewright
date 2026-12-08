// Copied from the suite template scenewright-procedural templates/oklab.js (unchanged below this line).
// Oklab / OkLCh colour mixing for gradients, palettes and time-of-day ramps (read with references/recipes/oklab-gradients.md).
// Runs in the browser and in Node. Colours are [r, g, b] arrays; *Srgb functions take and return display sRGB in 0..1,
// the rest work on linear RGB (what lighting and Three.js colour management use).
// Matrices and the transfer function: Björn Ottosson, "A perceptual color space for image processing" (2020),
// https://bottosson.github.io/posts/oklab/ (public domain / MIT). Code is the suite's own.
// Idea to route gradients through Oklab by default: shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills).

export const srgbToLinear = (c) => c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
export const linearToSrgb = (c) => c.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(x, 0) ** (1 / 2.4) - 0.055));

/** Linear sRGB -> Oklab [L, a, b]. L is 0 (black) .. 1 (white). */
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Oklab -> linear sRGB (may leave 0..1 for colours outside the sRGB gamut; see clampChroma). */
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export const oklabToOklch = ([L, a, b]) => [L, Math.hypot(a, b), Math.atan2(b, a)];
export const oklchToOklab = ([L, C, h]) => [L, C * Math.cos(h), C * Math.sin(h)];

/** Mix two linear colours in Oklab (straight line: hue may pass through grey only for near-opposite hues). */
export function mixOklab(c0, c1, t) {
  const A = linearToOklab(c0), B = linearToOklab(c1);
  return oklabToLinear(A.map((v, i) => v + (B[i] - v) * t));
}

/** Mix in OkLCh: lightness and chroma linearly, hue the short way round. Keeps saturation through the middle. */
export function mixOklch(c0, c1, t) {
  const [L0, C0, h0] = oklabToOklch(linearToOklab(c0)), [L1, C1, h1] = oklabToOklch(linearToOklab(c1));
  let dh = h1 - h0;
  if (dh > Math.PI) dh -= 2 * Math.PI;
  if (dh < -Math.PI) dh += 2 * Math.PI;
  const h = C0 < 1e-4 ? h1 : C1 < 1e-4 ? h0 : h0 + dh * t; // a grey end has no hue: take the other end's
  return clampChroma(oklabToLinear(oklchToOklab([L0 + (L1 - L0) * t, C0 + (C1 - C0) * t, h])));
}

/** Bring an out-of-gamut linear colour back inside by lowering chroma at constant L and hue (bisection). */
export function clampChroma(c) {
  if (c.every((x) => x >= -1e-6 && x <= 1 + 1e-6)) return c.map((x) => Math.min(Math.max(x, 0), 1));
  const [L, C, h] = oklabToOklch(linearToOklab(c));
  let lo = 0, hi = C;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2, t = oklabToLinear(oklchToOklab([L, mid, h]));
    if (t.every((x) => x >= -1e-6 && x <= 1 + 1e-6)) lo = mid; else hi = mid;
  }
  return oklabToLinear(oklchToOklab([L, lo, h])).map((x) => Math.min(Math.max(x, 0), 1));
}

/** Sample a gradient of stops [{ at: 0..1, color: [r,g,b] linear }] sorted by `at`, mixed in OkLCh (or 'oklab'). */
export function gradient(stops, t, space = 'oklch') {
  const mix = space === 'oklab' ? mixOklab : mixOklch;
  if (t <= stops[0].at) return stops[0].color.slice();
  if (t >= stops[stops.length - 1].at) return stops[stops.length - 1].color.slice();
  for (let i = 1; i < stops.length; i++)
    if (t <= stops[i].at) return mix(stops[i - 1].color, stops[i].color, (t - stops[i - 1].at) / (stops[i].at - stops[i - 1].at));
  return stops[stops.length - 1].color.slice();
}

/** Bake a gradient into an RGBA8 sRGB lookup row (Uint8Array, n * 4) for a DataTexture: mixing stays on the CPU. */
export function bakeGradient(stops, n = 256, space = 'oklch') {
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const c = linearToSrgb(gradient(stops, i / (n - 1), space));
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(Math.min(Math.max(c[k], 0), 1) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The same Oklab mix for shaders (GLSL ES 3.00 / WebGL2), linear RGB in and out. */
export const OKLAB_GLSL = /* glsl */ `
vec3 linearToOklab(vec3 c) {
  vec3 lms = vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
                  dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
                  dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
  return vec3(dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
              dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
              dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 oklabToLinear(vec3 o) {
  vec3 lms = vec3(o.x + 0.3963377774 * o.y + 0.2158037573 * o.z,
                  o.x - 0.1055613458 * o.y - 0.0638541728 * o.z,
                  o.x - 0.0894841775 * o.y - 1.2914855480 * o.z);
  lms = lms * lms * lms;
  return vec3(dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
              dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
              dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
vec3 mixOklab(vec3 a, vec3 b, float t) { return max(oklabToLinear(mix(linearToOklab(a), linearToOklab(b), t)), 0.0); }
`;
