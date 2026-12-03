// Shared basic math: seeded RNG, integer hash, 2D value noise, fbm. Written fresh (after the idea of procgen-core.js in scenewright-procedural).
// Runs in both the browser and Node (used by the flight-path check script).

export function mulberry32(a) {
  a >>>= 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// hash of a few integers + seed → uint32 (for a separate random stream per system, per chunk)
export function hashI(a, b = 0, c = 0, seed = 0) {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (a | 0), 0x85ebca6b); h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35); h ^= h >>> 16;
  h = Math.imul(h ^ (c | 0), 0x27d4eb2f); h ^= h >>> 15;
  h = Math.imul(h, 0x165667b1); h ^= h >>> 13;
  return h >>> 0;
}
export const rand01 = (a, b, c, seed) => hashI(a, b, c, seed) / 4294967296;
// random streams split by system name: adding a new system does not reshuffle the others
export const stream = (name, seed, a = 0, b = 0) => mulberry32(hashI(a, b, fnv1a(name), seed));

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const fract = (x) => x - Math.floor(x);
export const TAU = Math.PI * 2;

// 2D value noise, [-1, 1], quintic interpolation. Inputs are doubles (world coordinates stay precise out to hundreds of km).
export function vnoise2(x, z, seed = 0) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = rand01(xi, zi, 0, seed), b = rand01(xi + 1, zi, 0, seed), c = rand01(xi, zi + 1, 0, seed), d = rand01(xi + 1, zi + 1, 0, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}
export function fbm2(x, z, oct = 3, seed = 0) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise2(x, z, seed + i * 101); n += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; a *= 0.5; }
  return s / n;
}
// seamless 1D noise along s (for parameters along the flight path)
export function vnoise1(x, seed = 0) {
  const xi = Math.floor(x), f = x - xi, u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = rand01(xi, 7, 0, seed), b = rand01(xi + 1, 7, 0, seed);
  return (a + (b - a) * u) * 2 - 1;
}
