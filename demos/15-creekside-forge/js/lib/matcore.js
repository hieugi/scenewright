// matcore.js — CPU material texture generation for scenewright-materials. New code written for scenewright, free to use.
// Runs in Node, Web Workers and browsers; no dependencies.
//
// Contains: hash, seamless gradient noise (period parameter), fbm, Voronoi, scratches, damage masks (zone/chip/stain/run,
// technique from the harbor FPS case study), Voronoi with a true border distance and hierarchical (multi-generation)
// cracks, operations on seamless 2D fields (blur, cavity, convexity, Sobel normal), packing albedo sRGB / ORM / normal
// into RGBA8, and bakeSurface() which runs a surf(u, v) function over a whole texture.
//
// Sources: hierCracks() follows the generation scheme of glsl-studies (Gökay Aydoğan, MIT,
// https://github.com/gokayfem/glsl-studies), `sculpt/lib/04_mudcrack.glsl` (reseeding per older cell, clamping by the
// older border distance, width/depth falloff .55 per generation, plate-edge curl over .08 cell); the code, the Voronoi
// border distance and the crack profile are written for scenewright.
//
// Conventions: u, v in [0, 1) of one tile. Every noise function takes `per` = number of periods per tile (an integer), so
// the texture tiles seamlessly. Colour is computed in LINEAR space; it is converted to sRGB only when packing albedo.
// Matching GLSL version (GPU bake): pbr-bake.js.

// ---------------------------------------------------------------------------------------------------------------
// Hash and noise
// ---------------------------------------------------------------------------------------------------------------

const mod = (a, n) => ((a % n) + n) % n;

/** 2D integer hash + seed → [0, 1). PCG/xorshift style, uniform enough for textures. */
export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10); // quintic fade: continuous derivative, smooth normals

function grad(ix, iy, px, py, seed, dx, dy) {
  const a = hash2(mod(ix, px), mod(iy, py), seed) * Math.PI * 2;
  return Math.cos(a) * dx + Math.sin(a) * dy;
}

/**
 * Seamless gradient noise. (x, y) in grid cells; the grid repeats after px × py cells.
 * Returns [0, 1] (0.5 on average).
 */
export function gnoise(x, y, px, py = px, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fade(fx), v = fade(fy);
  const n00 = grad(ix, iy, px, py, seed, fx, fy);
  const n10 = grad(ix + 1, iy, px, py, seed, fx - 1, fy);
  const n01 = grad(ix, iy + 1, px, py, seed, fx, fy - 1);
  const n11 = grad(ix + 1, iy + 1, px, py, seed, fx - 1, fy - 1);
  const n = (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
  return Math.min(1, Math.max(0, 0.5 + n * 0.7071));
}

/**
 * Seamless fbm over the tile [0,1)²: the first octave has `per` periods, each octave doubles frequency and period.
 * per is a number or [px, py] (stretched grain: [40, 2]). Returns [0, 1].
 */
export function fbm(u, v, { per = 4, octaves = 5, gain = 0.5, seed = 0 } = {}) {
  let [px, py] = Array.isArray(per) ? per : [per, per];
  let amp = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (gnoise(u * px, v * py, px, py, seed + o * 101) - 0.5);
    norm += amp;
    amp *= gain; px *= 2; py *= 2;
  }
  return Math.min(1, Math.max(0, 0.5 + sum / norm * 1.6));
}

/**
 * Seamless Voronoi over the tile [0,1)², `per` cells per axis. Returns { f1, f2, id } (distances in cell units; id ∈ [0,1)).
 * f1: pits, pebbles, scales, bubbles; f2 − f1: cell borders (cracks, joints); id: per-cell colour.
 */
export function voronoi(u, v, { per = 8, jitter = 0.9, seed = 0 } = {}) {
  const [px, py] = Array.isArray(per) ? per : [per, per];
  const x = u * px, y = v * py;
  const ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(ix + i, px), cy = mod(iy + j, py);
    const ox = 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter;
    const oy = 0.5 + (hash2(cx, cy, seed + 7) - 0.5) * jitter;
    const dx = ix + i + ox - x, dy = iy + j + oy - y;
    const d = Math.hypot(dx, dy);
    if (d < f1) { f2 = f1; f1 = d; id = hash2(cx, cy, seed + 13); } else if (d < f2) f2 = d;
  }
  return { f1, f2, id };
}

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/**
 * Seamless scratches: a grid of `per` cells, each holding a short segment with probability `density`, at angle ± spread (rad).
 * width, len in cell units. Returns [0, 1] (1 = on a scratch).
 */
export function scratches(u, v, { per = 24, density = 0.5, angle = 0, spread = 0.3, width = 0.03, len = 0.9, seed = 0 } = {}) {
  const x = u * per, y = v * per;
  const ix = Math.floor(x), iy = Math.floor(y);
  let m = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(ix + i, per), cy = mod(iy + j, per);
    if (hash2(cx, cy, seed) > density) continue;
    const a = angle + (hash2(cx, cy, seed + 3) - 0.5) * 2 * spread;
    const ox = ix + i + hash2(cx, cy, seed + 5), oy = iy + j + hash2(cx, cy, seed + 9);
    const dx = x - ox, dy = y - oy;
    const along = dx * Math.cos(a) + dy * Math.sin(a);
    const across = -dx * Math.sin(a) + dy * Math.cos(a);
    const half = len * 0.5 * (0.5 + hash2(cx, cy, seed + 11));
    if (Math.abs(along) > half) continue;
    const w = width * (1 - (along / half) ** 2); // tapered ends
    m = Math.max(m, 1 - smoothstep(0, w, Math.abs(across)));
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Shared damage masks (weathering.md §3)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Damage masks for painted or coated surfaces. amt 0..1 (new → wrecked). Returns { zone, chip, stain, run }.
 * - zone: clustered damage area (most of the surface is clean at low amt).
 * - chip: paint gone to the substrate (stretched Voronoi flakes, warped edges, plus broken-up scratches).
 * - stain: oxidation halo around chips. run: streaks running down (decreasing v = down; v = 1 is the tile's top edge).
 * `up` = "up" direction in the tile: 1 if increasing v is up (Three.js texture default), −1 if reversed.
 */
export function damageMasks(u, v, { amt = 0.4, seed = 0, up = 1 } = {}) {
  const lo = fbm(u, v, { per: 2, octaves: 4, seed: seed + 1 });
  const zone = smoothstep(0.82 - amt * 0.45, 0.95 - amt * 0.4, lo + amt * 0.25);
  const warp = fbm(u, v, { per: 8, octaves: 3, seed: seed + 2 }) - 0.5;
  const c = voronoi(u + warp * 0.03, v + warp * 0.03, { per: [20, 11], jitter: 1, seed: seed + 3 });
  const big = 1 - smoothstep(0.18 + 0.25 * c.id * amt, 0.22 + 0.25 * c.id * amt, c.f1);
  const small = 1 - smoothstep(0.1, 0.14, voronoi(u, v, { per: [48, 30], seed: seed + 4 }).f1);
  const scr = scratches(u, v, { per: 20, density: 0.35, angle: 0.4, spread: 0.6, width: 0.03, seed: seed + 5 })
    * smoothstep(0.4, 0.6, fbm(u, v, { per: 6, octaves: 2, seed: seed + 6 })); // broken up
  const chip = clamp01(Math.max(big * (c.id < 0.5 + amt * 0.4 ? 1 : 0), small * 0.8, scr) * zone);
  const stain = clamp01(zone * smoothstep(0.35, 0.18, c.f1) * (1 - chip) * 0.8);
  // streaks: fbm stretched vertically, only below chipped areas (takes the chip mask at a few points above)
  const streak = fbm(u, v, { per: [60, 1], octaves: 3, seed: seed + 8 });
  let above = 0;
  for (let k = 1; k <= 4; k++) above = Math.max(above, zone * (1 - smoothstep(0.15, 0.3, voronoi(u, v + up * k * 0.03, { per: [20, 11], jitter: 1, seed: seed + 3 }).f1)) / k);
  const run = clamp01(above * smoothstep(0.45, 0.75, streak) * (1 - chip));
  return { zone, chip, stain, run };
}

// ---------------------------------------------------------------------------------------------------------------
// Voronoi border distance and hierarchical cracks (noise-patterns.md §2, recipes/hierarchical-cracks.md)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Seamless Voronoi with the distance to the cell border (straight-line distance to the nearest bisector between the
 * point's own site and a neighbour site, over a 5×5 block of cells; jitter ≤ 1). Unlike f2 − f1 it does not swell at
 * cell corners, so crack widths stay even. Same site layout and id as voronoi(). Returns { edge, f1, id } in cell units.
 */
export function voronoiEdge(u, v, { per = 8, jitter = 0.9, seed = 0 } = {}) {
  const [px, py] = Array.isArray(per) ? per : [per, per];
  const x = u * px, y = v * py;
  const ix = Math.floor(x), iy = Math.floor(y);
  const sx = new Float64Array(25), sy = new Float64Array(25), sc = new Int32Array(50);
  let best = 0, bd = Infinity, k = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++, k++) {
    const cx = mod(ix + i, px), cy = mod(iy + j, py);
    sx[k] = ix + i + 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter;
    sy[k] = iy + j + 0.5 + (hash2(cx, cy, seed + 7) - 0.5) * jitter;
    sc[k * 2] = cx; sc[k * 2 + 1] = cy;
    const d2 = (sx[k] - x) ** 2 + (sy[k] - y) ** 2;
    if (d2 < bd) { bd = d2; best = k; }
  }
  let edge = Infinity;
  for (k = 0; k < 25; k++) {
    if (k === best) continue;
    const len = Math.hypot(sx[k] - sx[best], sy[k] - sy[best]);
    if (len < 1e-9) continue;
    // signed distance of p to the bisector of sites best and k: (|p − s_k|² − |p − s_best|²) / (2 |s_k − s_best|)
    edge = Math.min(edge, ((sx[k] - x) ** 2 + (sy[k] - y) ** 2 - bd) / (2 * len));
  }
  return { edge: Math.max(0, edge), f1: Math.sqrt(bd), id: hash2(sc[best * 2], sc[best * 2 + 1], seed + 13) };
}

/**
 * Seamless hierarchical crack network over the tile [0,1)² (drying mud, crazed glaze, cracked paint, crème brûlée).
 * Generation 1: Voronoi borders, `per` cells per tile. Generation n+1: Voronoi `genScale` times finer, RESEEDED inside
 * each generation-n cell and its border distance clamped by the generation-n one, so younger cracks stop on older
 * ones (T-junctions) and the jump of the reseeded pattern happens on an older crack, where it is hidden.
 * Lengths in generation-1 cell units; depth in caller units.
 * Options: gens 1..3; width = gen-1 half-width at the mouth; falloff = [width, depth] ratio per generation;
 * widthVar = width variation along a crack; softness = floor share of the half-width (0 = V groove, 0.8 = flat floor);
 * warp ≤ 0.3 bends the cracks (more folds the domain: crack widths balloon into blobs);
 * young 0..1 = share of finest cracks still closed (they end in nothing); curl = plate-edge lift, × depth.
 * Returns { height (≤ curl·depth; −depth on a gen-1 floor), crack 0..1 (depth / gen-1 depth), gen (0 = no crack,
 * 1..gens = deepest cut here), edge (distance to the nearest crack centreline), plate (finest cell id), e: [per gen] }.
 */
export function hierCracks(u, v, {
  per = 4, gens = 3, genScale = 2.5, width = 0.03, depth = 1, falloff = [0.55, 0.55], widthVar = 0.35,
  softness = 0.35, warp = 0.25, young = 0.5, curl = 0, seed = 0,
} = {}) {
  const wp = Math.max(1, Math.round(per * 1.3));
  const wu = u + warp / per * (fbm(u, v, { per: wp, octaves: 2, seed: seed + 21 }) - 0.5);
  const wv = v + warp / per * (fbm(u, v, { per: wp, octaves: 2, seed: seed + 22 }) - 0.5);
  const pulse = 1 + widthVar * (2 * fbm(u, v, { per: Math.max(1, Math.round(per * 3)), octaves: 2, seed: seed + 23 }) - 1);
  const closed = young > 0 ? 1 - young * (1 - smoothstep(0.35, 0.6, fbm(u, v, { per: Math.max(1, Math.round(per * 3)), octaves: 2, seed: seed + 24 }))) : 1;
  const e = [];
  let p = per, sd = seed, lim = Infinity, plate = 0, open = 0, cut = 0, gen = 0;
  for (let g = 0; g < gens; g++) {
    const c = voronoiEdge(wu, wv, { per: p, jitter: 0.9, seed: sd });
    const eg = Math.min(c.edge * per / p, lim); // clamp: never farther from a crack than the older network says
    lim = eg; e.push(eg); plate = c.id;
    let W = width * falloff[0] ** g * pulse;
    let D = depth * falloff[1] ** g;
    if (g === gens - 1 && g > 0) { W *= closed; D *= closed; } // youngest cracks: some still shut
    const o = W > 1e-9 ? 1 - smoothstep(W * softness, W, eg) : 0;
    open = Math.max(open, o);
    if (D * o > cut) { cut = D * o; gen = g + 1; }
    sd = seed + 1000 * (g + 1) + Math.floor(c.id * 65536); // reseed the next generation per cell of this one
    p = Math.max(p + 1, Math.round(p * genScale));
  }
  const fe = Math.min(e[0], e[1] ?? Infinity);
  const top = curl * depth * Math.exp(-fe / 0.08) * (1 - open);
  return { height: top - cut, crack: depth > 0 ? cut / depth : 0, gen, edge: Math.min(...e), plate, e };
}

// ---------------------------------------------------------------------------------------------------------------
// Seamless 2D fields (Float32Array w×h, index y*w + x, wrapping edges)
// ---------------------------------------------------------------------------------------------------------------

/** Build a w×h field from f(u, v) (u, v at texel centres). */
export function field(w, h, f) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = f((x + 0.5) / w, (y + 0.5) / h);
  return out;
}

/** Separable box blur, wrapping edges, repeated `passes` times (3 ≈ Gaussian). r in texels. */
export function blur(src, w, h, r, passes = 3) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[y * w + mod(k, w)];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = s / n;
        s += a[y * w + mod(x + r + 1, w)] - a[y * w + mod(x - r, w)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += b[mod(k, h) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / n;
        s += b[mod(y + r + 1, h) * w + x] - b[mod(y - r, h) * w + x];
      }
    }
  }
  return a;
}

/** Cavity (crevices, hollows) = blur(height) − height, positive in hollows; times `scale`, clamped to [0, 1]. */
export function cavity(height, w, h, r = 4, scale = 8) {
  const b = blur(height, w, h, r);
  return b.map((bv, i) => clamp01((bv - height[i]) * scale));
}

/** Convexity (edges, ridges) from the negated Laplacian of height, clamped to [0, 1]. scale relative to height slope per texel. */
export function convexity(height, w, h, scale = 20) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = height[y * w + x];
    const lap = height[y * w + mod(x - 1, w)] + height[y * w + mod(x + 1, w)]
      + height[mod(y - 1, h) * w + x] + height[mod(y + 1, h) * w + x] - 4 * c;
    out[y * w + x] = clamp01(-lap * scale);
  }
  return out;
}

/**
 * Tangent-space normal from height with a 3×3 Sobel (wrapping). strength: extra slope factor (≈ real height / texel size).
 * Returns Float32Array w*h*3 of normalised normals. OpenGL convention (+Y up, as in Three.js), array y increases with v.
 */
export function sobelNormal(height, w, h, strength = 1) {
  const out = new Float32Array(w * h * 3);
  const H = (x, y) => height[mod(y, h) * w + mod(x, w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = (H(x + 1, y) - H(x - 1, y)) * 0.5 + (H(x + 1, y + 1) + H(x + 1, y - 1) - H(x - 1, y + 1) - H(x - 1, y - 1)) * 0.25;
    const gy = (H(x, y + 1) - H(x, y - 1)) * 0.5 + (H(x + 1, y + 1) + H(x - 1, y + 1) - H(x + 1, y - 1) - H(x - 1, y - 1)) * 0.25;
    let nx = -gx * strength + 0, ny = -gy * strength + 0, nz = 1; // + 0: drop -0
    const l = Math.hypot(nx, ny, nz);
    const i = (y * w + x) * 3;
    out[i] = nx / l; out[i + 1] = ny / l; out[i + 2] = nz / l;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// RGBA8 packing
// ---------------------------------------------------------------------------------------------------------------

export const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const b8 = (x) => Math.round(clamp01(x) * 255);

/**
 * Run surf(u, v, ctx) for every texel and pack the result. surf returns { albedo:[r,g,b] linear, height, rough, metal, ao? }.
 * Returns { size, albedo, orm, normal, height }: three RGBA8 images (Uint8ClampedArray) + height as Float32Array.
 * - albedo: converted to sRGB (use colorSpace = SRGBColorSpace).
 * - orm: R = AO (times cavity-based AO if aoFromHeight > 0), G = roughness, B = metalness (linear).
 * - normal: Sobel from height (bumpStrength).
 * Tip: run it in a Web Worker and transfer the buffers as transferables (bake-and-shade.md §3).
 */
export function bakeSurface(surf, size, { bumpStrength = 4, aoFromHeight = 0.6, aoRadius = 3, ctx = {} } = {}) {
  const w = size, h = size, n = w * h;
  const alb = new Float32Array(n * 3), rough = new Float32Array(n), metal = new Float32Array(n), ao = new Float32Array(n);
  const height = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const s = surf((x + 0.5) / w, (y + 0.5) / h, ctx);
    alb[i * 3] = s.albedo[0]; alb[i * 3 + 1] = s.albedo[1]; alb[i * 3 + 2] = s.albedo[2];
    height[i] = s.height ?? 0.5; rough[i] = s.rough ?? 0.8; metal[i] = s.metal ?? 0; ao[i] = s.ao ?? 1;
  }
  const cav = aoFromHeight > 0 ? cavity(height, w, h, Math.max(1, Math.round(aoRadius * size / 512))) : null;
  const nrm = sobelNormal(height, w, h, bumpStrength * size / 512);
  const A = new Uint8ClampedArray(n * 4), O = new Uint8ClampedArray(n * 4), N = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    A[i * 4] = b8(linearToSrgb(alb[i * 3])); A[i * 4 + 1] = b8(linearToSrgb(alb[i * 3 + 1])); A[i * 4 + 2] = b8(linearToSrgb(alb[i * 3 + 2])); A[i * 4 + 3] = 255;
    const a = ao[i] * (cav ? 1 - aoFromHeight * cav[i] : 1);
    O[i * 4] = b8(a); O[i * 4 + 1] = b8(Math.max(0.03, rough[i])); O[i * 4 + 2] = b8(metal[i]); O[i * 4 + 3] = 255;
    N[i * 4] = b8(nrm[i * 3] * 0.5 + 0.5); N[i * 4 + 1] = b8(nrm[i * 3 + 1] * 0.5 + 0.5); N[i * 4 + 2] = b8(nrm[i * 3 + 2] * 0.5 + 0.5); N[i * 4 + 3] = 255;
  }
  return { size, albedo: A, orm: O, normal: N, height };
}

/** Estimated GPU memory (MB) of `maps` RGBA8 textures of size², with mipmaps (×4/3). */
export const textureMB = (size, maps = 3) => size * size * 4 * maps * (4 / 3) / (1024 * 1024);
