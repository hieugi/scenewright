// texel-textures.js — "texel art" detail layers generated in code: 64×64 tileable textures for a pixel-rendered world
// (dirt, rock, masonry, wood, cobble, metal, slate, cloth, plain, bone, thatch).
// Adapted from an isometric tower-defense case study; noise periods made exact so every layer tiles. Free to use.
// Runs in the browser (ES module) and in Node 22+. No dependencies; `toThree` takes the THREE namespace as an argument.
//
// Encoding (RGBA8 per texel): RGB = albedo multiplier × 127.5 (so 1.0 is mid-grey; the shader does `col *= tex.rgb * 2`),
// A = height 0..1 (for bump from derivatives). Use one DataArrayTexture with NearestFilter for the albedo look and a
// second view of the same data with LinearFilter for the height, so the bump is smooth while the colour stays blocky.

export const TEXEL_SIZE = 64;
export const TEXEL_LAYERS = ['dirt', 'rock', 'masonry', 'wood', 'cobble', 'metal', 'slate', 'cloth', 'plain', 'bone', 'thatch'];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Integer hash of (x, y, seed) → [0, 1). Murmur-style finaliser.
export function h2(x, y, s) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Value noise that repeats every perX × perY lattice cells (integer periods).
export function pnoise2(x, y, perX, perY, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const mx = (k) => ((k % perX) + perX) % perX, my = (k) => ((k % perY) + perY) % perY;
  const a = h2(mx(xi), my(yi), s), b = h2(mx(xi + 1), my(yi), s), c = h2(mx(xi), my(yi + 1), s), d = h2(mx(xi + 1), my(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Periodic fBm: octave i doubles both the frequency and the period, so the sum keeps period `per`.
export function pfbm(x, y, per, s = 0, oct = 3) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) { sum += a * pnoise2(x * f, y * f, per * f, per * f, s + i * 31); n += a; a *= 0.5; f *= 2; }
  return sum / n;
}

// Build every layer. Same seed → same bytes. Returns { data, layers, size }.
export function makeTexelLayers({ seed = 0 } = {}) {
  const N = TEXEL_SIZE, L = TEXEL_LAYERS.length, data = new Uint8Array(N * N * 4 * L);
  const S = Math.imul(seed | 0, 7919);                       // offsets every hash stream
  const H = (x, y, s) => h2(x, y, s + S), P = (x, y, px, py, s) => pnoise2(x, y, px, py, s + S);
  const F = (x, y, per, s, oct) => pfbm(x, y, per, s + S, oct);
  const put = (layer, x, y, r, g, b, h) => {
    const i = ((layer * N + y) * N + x) * 4;
    data[i] = clamp(r * 127.5, 0, 255); data[i + 1] = clamp(g * 127.5, 0, 255); data[i + 2] = clamp(b * 127.5, 0, 255);
    data[i + 3] = clamp(h * 255, 0, 255);
  };
  const CG = 8, CS = N / CG, sites = [];                     // jittered grid of Voronoi sites for the cobbles
  for (let j = 0; j < CG; j++) for (let i = 0; i < CG; i++)
    sites.push([(i + 0.2 + 0.6 * H(i, j, 11)) * CS, (j + 0.2 + 0.6 * H(i, j, 12)) * CS, H(i, j, 13), H(i, j, 14)]);

  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    { // dirt: two fbm scales, rare pebbles and pits
      const n = F(x / 8, y / 8, 8, 1, 4), sp = H(x, y, 3), n2 = F(x / 16, y / 16, 4, 5, 2);
      let m = 0.78 + 0.34 * n + (n2 - 0.5) * 0.2, h = 0.35 + 0.35 * n;
      if (sp > 0.985) { m += 0.14; h += 0.4; } else if (sp < 0.03) { m -= 0.1; h -= 0.12; }
      put(0, x, y, m * 1.02, m, m * 0.97, h);
    }
    { // rock: fbm + thin cracks where two noises cross a level + strata bands
      const n = F(x / 8, y / 8, 8, 21, 4), n2 = F(x / 16, y / 16, 4, 23, 3), n3 = F(x / 16 + 9, y / 16 + 3, 4, 27, 3);
      const crack = (Math.abs(n2 - 0.5) < 0.022 || Math.abs(n3 - 0.52) < 0.016) ? 1 : 0;
      const strata = Math.sin((y + n2 * 26) * Math.PI * 2 / 16) * 0.05;
      const m = 0.74 + 0.42 * n + strata - crack * 0.34 + (H(x, y, 29) - 0.5) * 0.08, h = 0.3 + 0.6 * n - crack * 0.4;
      put(1, x, y, m, m, m * 1.03, h);
    }
    { // masonry: 16×8 bricks in running bond, 1-texel mortar, lit top/left edge, dark bottom/right edge
      const row = Math.floor(y / 8), ox = (row & 1) ? 8 : 0, bx = Math.floor((x + ox) / 16), lx = (x + ox) % 16, ly = y % 8;
      const id = H(bx % 4, row, 31), id2 = H(bx % 4, row, 32);
      const mortar = ly === 0 || lx === 0, n = P(x / 2, y / 2, 32, 32, 33) - 0.5;
      let m = 0.8 + 0.32 * id + n * 0.2, h = 0.66 + 0.2 * id2 + n * 0.15;
      if (id2 > 0.86) { m -= 0.12; h -= 0.22; }
      if (ly === 1 || lx === 1) m += 0.09;
      if (ly === 7 || lx === 15) m -= 0.1;
      let r = m * (1 + (id - 0.5) * 0.06), g = m, b = m * (1 - (id - 0.5) * 0.08);
      if (mortar) { r = g = b = 0.46 + n * 0.1; h = 0.12; }
      put(2, x, y, r, g, b, h);
    }
    { // wood: 8-texel planks, stretched grain noise, one butt joint per plank, nail heads, an occasional knot
      const pl = Math.floor(x / 8), lx = x % 8, id = H(pl, 0, 41);
      const grain = P(x * 1.25, y / 8, 80, 8, 42 + pl), g2 = P(x * 2.5, y / 4, 160, 16, 44);
      let m = 0.8 + 0.28 * id + (grain - 0.5) * 0.34 + (g2 - 0.5) * 0.12, h = 0.55 + grain * 0.25;
      const joint = Math.floor(8 + id * 48);
      if (lx === 0 || y === joint) { m = 0.42; h = 0.1; }
      else if (lx === 1) m += 0.06; else if (lx === 7) m -= 0.08;
      if ((y === (joint + 3) % N || y === (joint + N - 3) % N) && (lx === 2 || lx === 6)) { m = 0.38; h = 0.8; }
      const ky = (joint + 29) % N, dy = Math.min(Math.abs(y - ky), N - Math.abs(y - ky)), knot = (lx - 4) ** 2 + dy * dy;
      if (knot < 5 && id > 0.5) m -= 0.2 * (1 - knot / 5);
      put(3, x, y, m * 1.03, m, m * 0.95, h);
    }
    { // cobble: wrapped Voronoi; F2 − F1 < 1.15 is the joint, a dome shape inside each stone
      let d1 = 1e9, d2 = 1e9, s1 = null;
      for (const s of sites) {
        let dx = Math.abs(x + 0.5 - s[0]), dy = Math.abs(y + 0.5 - s[1]); if (dx > N / 2) dx = N - dx; if (dy > N / 2) dy = N - dy;
        const d = Math.sqrt(dx * dx * 0.85 + dy * dy * 1.15);
        if (d < d1) { d2 = d1; d1 = d; s1 = s; } else if (d < d2) d2 = d;
      }
      const edge = d2 - d1, n = P(x / 2, y / 2, 32, 32, 51) - 0.5;
      let r, g, b, h;
      if (edge < 1.15) { const m = 0.36 + n * 0.1; h = 0.04; r = m * 1.04; g = m; b = m * 0.95; }
      else {
        const dome = smooth(1.15, 4.2, edge), m = 0.7 + 0.42 * s1[2] + n * 0.16 + dome * 0.1, warm = (s1[3] - 0.5) * 0.12;
        h = 0.25 + 0.7 * dome + n * 0.1; r = m * (1 + warm); g = m; b = m * (1 - warm);
        if (s1[2] > 0.9) { r *= 0.8; g *= 0.8; b *= 0.82; h *= 0.7; }
      }
      put(4, x, y, r, g, b, h);
    }
    { // metal: vertical streaks, rust patches, pits, rivets on a 16-texel grid
      const st = P(x / 4, y * 1.5, 16, 96, 61) - 0.5, rust = F(x / 16, y / 16, 4, 63, 3), pit = H(x, y, 65);
      const m = 0.92 + st * 0.22; let r = m, g = m, b = m * 1.03, h = 0.5 + st * 0.12;
      if (rust > 0.58) { const k = smooth(0.58, 0.72, rust); r = lerp(r, m * 1.05, k); g = lerp(g, m * 0.74, k); b = lerp(b, m * 0.55, k); h -= 0.08 * k; }
      if (pit < 0.03) { r *= 0.7; g *= 0.7; b *= 0.7; h -= 0.2; }
      if ((x % 16 === 2 || x % 16 === 13) && (y % 16 === 2 || y % 16 === 13)) { r *= 1.25; g *= 1.25; b *= 1.25; h = 1; }
      put(5, x, y, r, g, b, h);
    }
    { // slate: 8×8 overlapping tiles, height rises down each tile, dark gap at the top
      const row = Math.floor(y / 8), ox = (row & 1) ? 4 : 0, bx = Math.floor((x + ox) / 8), lx = (x + ox) % 8, ly = y % 8;
      const id = H(bx % 8, row, 71), n = P(x / 2, y / 2, 32, 32, 73) - 0.5;
      let m = 0.78 + 0.34 * id + n * 0.14, h = 0.3 + 0.55 * (ly / 7);
      if (ly === 7) m += 0.1; if (ly === 0) { m -= 0.3; h = 0.1; } if (lx === 0) { m -= 0.2; h -= 0.2; }
      put(6, x, y, m * 0.98, m, m * 1.05, h);
    }
    { // cloth: checker weave ±5 %, soft fbm, stains
      const w = ((x + y) & 1) ? 1.05 : 0.95, n = F(x / 16, y / 16, 4, 81, 3), st = F(x / 8 + 3, y / 8, 8, 83, 2);
      let m = w * (0.84 + 0.3 * n); if (st > 0.66) m *= 0.78;
      put(7, x, y, m, m, m, 0.5 + (w - 1) * 0.8);
    }
    { const n = P(x / 2, y / 2, 32, 32, 91) - 0.5; put(8, x, y, 1 + n * 0.07, 1 + n * 0.07, 1 + n * 0.07, 0.5 + n * 0.1); } // plain
    { // bone: long streaks and pits
      const st = P(x / 2, y / 8, 32, 8, 95) - 0.5, pit = H(x, y, 97);
      let m = 0.96 + st * 0.2; if (pit < 0.04) m -= 0.22;
      put(9, x, y, m * 1.02, m, m * 0.94, 0.5 + st * 0.25);
    }
    { // thatch: stretched straw noise, a dark course line every 16 rows
      const st = P(x * 1.5, y / 4, 96, 16, 101), row = y % 16;
      let m = 0.76 + 0.42 * st; if (row === 0) m -= 0.3; if (row === 1) m += 0.08;
      put(10, x, y, m * 1.04, m, m * 0.88, 0.3 + st * 0.5 + (row / 16) * 0.2);
    }
  }
  return { data, layers: TEXEL_LAYERS.slice(), size: N };
}

// Two DataArrayTextures over the same bytes: `albedo` (nearest: blocky texels) and `height` (linear: smooth bump).
export function toThree(THREE, out = makeTexelLayers()) {
  const mk = (linear) => {
    const t = new THREE.DataArrayTexture(out.data, out.size, out.size, out.layers.length);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
  };
  return { albedo: mk(false), height: mk(true) };
}
