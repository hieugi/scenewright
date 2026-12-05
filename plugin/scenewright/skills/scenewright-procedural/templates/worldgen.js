// worldgen.js: stateless building blocks for endless seeded overworlds. Pure JS, no dependencies, deterministic.
// Adapted from a pencil action-RPG case study; free to use. Runs in the browser (ES module) and in Node 22+.
// Guide: references/worldgen.md. Tests: tests/worldgen.test.mjs.
//
// Every function depends only on (seed, coordinates, options): no state, no Math.random, no clock. A chunk generated
// twice, in any order, is identical, so chunks can be evicted and rebuilt freely.
//
// Exports
//   hashInt, hash01, noise2, fbm2, ridged2, mulberry32, clamp, lerp, smoothstep   seeded helpers (2D gradient noise)
//   ring(x, z, inner, outer)                    0 inside `inner` of home, 1 beyond `outer`: the gate for every field
//   createTerrain(seed, opts)                   { land, height, moisture }: home island, warped continent, ridges,
//                                               rivers, lake basins, marsh flattening
//   latticeRoadDistance(x, z, opts)             distance to a warped lattice of roads; exactly 0 at every crossing
//   createClimate(seed, opts)                   climate(x, z, elev) → fields pulled toward neutral near home
//   band(v, lo, hi, soft)                       soft window for biome score functions
//   softmaxBiomeWeights(scores, sharpness, out) normalised weights in `out`, returns the best index
//   pickBiomeByHash(weights, roll)              dithered pick: index whose cumulative weight passes `roll`
//   pickPropRow(table, forest, roll)            prop table rows [id, sparse, dense, ...] interpolated by forest
//   districtPalette(set, district, stray, strayRoll, strayChance)
//   sitePerBlock(i, j, seed, block)             true at exactly one hashed crossing per block x block crossings
//   createSites(opts)                           { siteAt, near, inRange } with weighted kinds, suits, build() declines
//   flattenToSite(h, site, x, z)                lerp terrain to the site height inside r, fade ring to r + fade
//   findAt(i, j, seed, opts)                    one find per coarse cell, snapped to a prop cell, with spacing
//   placeName(i, j, seed, opts)                 syllable name; no doubled letter at the join
//   titled(base, pattern, fallback)             "{} Hollow" unless the base already ends in "hollow"
//   stampFootprint(cells, cpc, cell, x0, z0, prop, reach, onConflict)

// ------------------------------------------------------------ seeded helpers
export function hashInt(x, y, seed) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export const hash01 = (x, y, seed) => hashInt(x, y, seed) / 4294967296;

const GX = [1, -1, 1, -1, 1.4142, -1.4142, 0, 0];
const GY = [1, 1, -1, -1, 0, 0, 1.4142, -1.4142];
// 2D gradient noise, quintic fade, roughly [-1, 1] (most values within ±0.6)
export function noise2(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const g = (i, j) => hashInt(xi + i, yi + j, seed) & 7;
  const n = (k, dx, dy) => GX[k] * dx + GY[k] * dy;
  const a = n(g(0, 0), xf, yf), b = n(g(1, 0), xf - 1, yf), c = n(g(0, 1), xf, yf - 1), d = n(g(1, 1), xf - 1, yf - 1);
  const ab = a + (b - a) * u, cd = c + (d - c) * u;
  return ab + (cd - ab) * v;
}
export function fbm2(x, y, octaves, seed = 0, lacunarity = 2.03, gain = 0.5) {
  let amp = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y, seed + i * 131); norm += amp;
    x *= lacunarity; y *= lacunarity; amp *= gain;
  }
  return sum / norm;
}
// ridged: (1 - |n|)², each octave weighted by the previous one so ridges stay sharp and valleys stay smooth
export function ridged2(x, y, octaves, seed = 0) {
  let amp = 1, sum = 0, norm = 0, prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2(x, y, seed + i * 71)); n *= n;
    sum += n * amp * prev; norm += amp; prev = n;
    x *= 2.1; y *= 2.1; amp *= 0.5;
  }
  return sum / norm;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// 0 near home, 1 far away. Every field that makes the world harder or stranger is multiplied by one of these.
export const ring = (x, z, inner, outer) => smoothstep(inner, outer, Math.hypot(x, z));

// ------------------------------------------------------------ terrain
const TERRAIN = {
  warp: 60, warpFreq: 0.003, continentFreq: 0.0019, continentGain: 1.6, continentBias: 0.2,
  homeBoost: 0.75, homeRadius: 300, homeFloor: 0.3, // e += boost·exp(-r²/R²); e ≥ floor inside R/2 (start is land)
  landHeight: 7, seaDepth: 7, hillFreq: 0.011, hillAmp: [1, 3.6],
  mountains: { freq: 0.0016, ridgeFreq: 0.0058, height: 38, base: 4, ring: [150, 330] },
  rivers: { freq: 0.0027, width: [0.008, 0.04], below: [5, 10], ring: [70, 150], bed: -0.55 },
  basins: { freq: 0.006, threshold: [0.66, 0.82], ring: [170, 300], bed: -2.4, depth: 0.92 },
  marsh: { moisture: [0.68, 0.84], below: [3, 7.5], ring: [130, 250], level: 0.32, bump: 1.15 },
  moistureFreq: 0.0014,
};

export function createTerrain(seed, opts = {}) {
  const S = seed | 0, o = { ...TERRAIN, ...opts };
  const M = o.mountains, R = o.rivers, B = o.basins, W = o.marsh;
  // domain-warped continent; the home bump and floor make the start an island whatever the seed
  function land(x, z) {
    const wx = x + o.warp * noise2(x * o.warpFreq, z * o.warpFreq, S + 1);
    const wz = z + o.warp * noise2(x * o.warpFreq + 31.7, z * o.warpFreq - 12.3, S + 2);
    const r2 = (x * x + z * z) / (o.homeRadius * o.homeRadius);
    const e = fbm2(wx * o.continentFreq, wz * o.continentFreq, 4, S + 3) * o.continentGain + o.continentBias
      + o.homeBoost * Math.exp(-r2);
    return Math.max(e, o.homeFloor * (1 - smoothstep(0.1, 0.25, r2)));
  }
  const moisture = (x, z) => clamp(0.5 + 0.95 * fbm2(x * o.moistureFreq - 500, z * o.moistureFreq + 150, 2, S + 12), 0, 1);

  function height(x, z) {
    const e = land(x, z), r0 = Math.hypot(x, z);
    let h = e < 0 ? Math.max(e * 14, -o.seaDepth) : o.landHeight * (1 - Math.exp(-e * 3));
    const onLand = smoothstep(0, 0.12, e);
    const hillAmp = lerp(o.hillAmp[0], o.hillAmp[1], smoothstep(-0.2, 0.5, noise2(x * 0.0031 + 5.1, z * 0.0031 + 9.2, S + 4)));
    h += fbm2(x * o.hillFreq, z * o.hillFreq, 4, S + 5) * hillAmp * onLand;
    // ridged mountains only inland and only beyond the home ring
    let mm = smoothstep(0.08, 0.5, fbm2(x * M.freq + 90.1, z * M.freq - 40.7, 3, S + 6) + 0.12);
    mm *= smoothstep(0.1, 0.4, e) * smoothstep(M.ring[0], M.ring[1], r0);
    if (mm > 0) h += mm * mm * (ridged2(x * M.ridgeFreq, z * M.ridgeFreq, 4, S + 7) * M.height + M.base);
    // rivers: a thin band around the zero line of |fbm|, carved only where the ground is low
    const rv = Math.abs(fbm2(x * R.freq + 200.3, z * R.freq + 77.7, 2, S + 8));
    const chan = (1 - smoothstep(R.width[0], R.width[1], rv)) * (1 - smoothstep(R.below[0], R.below[1], h))
      * smoothstep(R.ring[0], R.ring[1], r0);
    if (chan > 0) h = lerp(h, Math.min(h, R.bed), chan);
    // lake basins: their own field, never on mountains
    const basin = smoothstep(B.threshold[0], B.threshold[1], 0.5 + 0.5 * fbm2(x * B.freq + 70, z * B.freq - 30, 2, S + 17))
      * onLand * smoothstep(B.ring[0], B.ring[1], r0) * (1 - mm);
    if (basin > 0) h = lerp(h, Math.min(h, B.bed), basin * B.depth);
    // marsh: wet lowland flattened to just above water, with a small bump so reeds have islands
    const wet = smoothstep(W.moisture[0], W.moisture[1], moisture(x, z)) * (1 - smoothstep(W.below[0], W.below[1], h))
      * onLand * smoothstep(W.ring[0], W.ring[1], r0);
    if (wet > 0) h = lerp(h, W.level + W.bump * fbm2(x * 0.05, z * 0.05, 2, S + 16), wet);
    return h;
  }
  return { land, height, moisture };
}

// ------------------------------------------------------------ roads on a lattice
// Roads are the lines x = k·L and z = k·L, domain-warped. The warp is scaled by a ramp that is 0 within `near` of the
// nearest crossing, so every crossing (k·L, m·L) lies exactly on two roads: places put there always sit on the road.
export function latticeRoadDistance(x, z, { L = 256, seed = 0, warp = 26, freq = 0.007, near = 24, far = 96 } = {}) {
  const dx0 = x - Math.round(x / L) * L, dz0 = z - Math.round(z / L) * L;
  const f = smoothstep(near, far, Math.hypot(dx0, dz0));
  const ax = x + warp * f * noise2(x * freq, z * freq, seed + 9);
  const az = z + warp * f * noise2(x * freq + 50, z * freq + 50, seed + 10);
  return Math.min(Math.abs(ax - Math.round(ax / L) * L), Math.abs(az - Math.round(az / L) * L));
}

// ------------------------------------------------------------ climate and biomes
const CLIMATE = {
  home: [110, 250], far: [150, 330],
  fields: {
    temp: { freq: 0.0013, gain: 1.05, off: [300, 300], seed: 11, neutral: 0.5 },
    moist: { freq: 0.0014, gain: 0.95, off: [-500, 150], seed: 12, neutral: 0.5 },
    magic: { freq: 0.0024, gain: 1.0, off: [900, -900], seed: 13, neutral: 0.45 },
    wild: { freq: 0.0019, gain: 1.05, off: [1300, 700], seed: 15, neutral: 0.45 },
  },
};
// climate(x, z, elev) → { elev, far, temp, moist, ... }: each field lerped toward its neutral value near home, so the
// start is always the plain biome; `far` (0 → 1 with distance) lets strange biomes score only away from home.
export function createClimate(seed, opts = {}) {
  const S = seed | 0, o = { ...CLIMATE, ...opts };
  const names = Object.keys(o.fields);
  return function climate(x, z, elev = 0, out = {}) {
    const r0 = Math.hypot(x, z), home = 1 - smoothstep(o.home[0], o.home[1], r0);
    out.elev = elev; out.far = smoothstep(o.far[0], o.far[1], r0);
    for (const k of names) {
      const F = o.fields[k];
      const v = clamp(0.5 + F.gain * fbm2(x * F.freq + F.off[0], z * F.freq + F.off[1], 2, S + F.seed), 0, 1);
      out[k] = lerp(v, F.neutral, home);
    }
    return out;
  };
}
export const band = (v, lo, hi, soft = 0.08) => smoothstep(lo - soft, lo + soft, v) * (1 - smoothstep(hi - soft, hi + soft, v));

// weights[i] = exp(k·(s_i − s_max)) / Σ. Subtracting the max keeps exp in range; the clamp at -30 keeps tiny weights
// from underflowing to garbage. Returns the best index (for the biome id map), weights land in `out`.
export function softmaxBiomeWeights(scores, sharpness = 9, out = new Float32Array(scores.length)) {
  let best = 0, bestScore = -Infinity, sum = 0;
  for (let i = 0; i < scores.length; i++) if (scores[i] > bestScore) { bestScore = scores[i]; best = i; }
  for (let i = 0; i < scores.length; i++) { out[i] = Math.exp(Math.max(-30, sharpness * (scores[i] - bestScore))); sum += out[i]; }
  for (let i = 0; i < scores.length; i++) out[i] /= sum;
  return best;
}
// roll = hash01(cellX, cellZ, seed): near a border neighbouring cells pick different biomes in proportion to the
// weights, so props dither across the border instead of stopping on a line.
export function pickBiomeByHash(weights, roll) {
  let i = 0;
  for (; i < weights.length - 1; i++) { roll -= weights[i]; if (roll <= 0) break; }
  return i;
}
// rows: [id, sparseChance, denseChance, palette?]; chance = lerp(sparse, dense, forest). The remainder is "no prop".
export function pickPropRow(table, forest, roll) {
  for (const row of table) { roll -= lerp(row[1], row[2], forest); if (roll <= 0) return row; }
  return null;
}
// district: a slow 0..1 field, so whole valleys share a leaf colour; `strayChance` of cells pick any colour instead
export function districtPalette(set, district, stray, strayRoll, strayChance = 0.22) {
  const t = stray < strayChance ? strayRoll : clamp(district * 1.6 - 0.3, 0, 0.999);
  return set[Math.floor(t * set.length)];
}

// ------------------------------------------------------------ sites on road crossings
// One crossing per block × block group is chosen by hash (markets, towns, a boss gate...). The home block keeps its
// own hand-made site, so it is skipped.
export function sitePerBlock(i, j, seed, block = 5, skipHome = true) {
  const half = Math.floor(block / 2), I = Math.floor((i + half) / block), J = Math.floor((j + half) / block);
  if (skipHome && I === 0 && J === 0) return false;
  return i === I * block - half + Math.floor(hash01(I, J, seed + 551) * block)
      && j === J * block - half + Math.floor(hash01(I, J, seed + 552) * block);
}

// kinds: [{ id, weight, suits?: [biomeId], build(ctx) → site | null }]. build may decline (too wet, too steep...).
// A site needs r (flat radius), fade (ring), h (flat height) and clear (no wild props inside).
export function createSites({ seed, L = 256, kinds, naturalHeight, biomeAt = () => null, chance = 0.82,
  homeKind = null, blockKind = null, block = 5 }) {
  const cache = new Map(), byId = new Map(kinds.map((k) => [k.id, k]));
  const pool = kinds.filter((k) => k.id !== homeKind && k.id !== blockKind && k.weight > 0);
  function siteAt(i, j) {
    const key = i + ',' + j;
    if (cache.has(key)) return cache.get(key);
    const x = i * L, z = j * L, natural = naturalHeight(x, z), biome = biomeAt(x, z, natural);
    let kind = null;
    if (homeKind && i === 0 && j === 0) kind = byId.get(homeKind);
    else if (blockKind && sitePerBlock(i, j, seed, block)) kind = byId.get(blockKind);
    else if (hash01(i, j, seed + 501) < chance) {
      const ok = pool.filter((k) => !k.suits || k.suits.includes(biome));
      let roll = hash01(i, j, seed + 503) * ok.reduce((n, k) => n + k.weight, 0);
      for (const k of ok) { roll -= k.weight; if (roll <= 0) { kind = k; break; } }
    }
    let site = null;
    if (kind) {
      const rand = (k) => hash01(i * 7 + k, j * 13 - k, seed + 510 + k);
      site = kind.build({ x, z, i, j, natural, biome, rand, name: placeName(i, j, seed) }) || null;
      if (site) Object.assign(site, { kind: kind.id, x, z, i, j, key });
    }
    cache.set(key, site);
    return site;
  }
  return {
    siteAt,
    near: (x, z) => siteAt(Math.round(x / L), Math.round(z / L)),
    inRange(x, z, range) {
      const out = [];
      for (let i = Math.floor((x - range) / L); i <= Math.ceil((x + range) / L); i++)
        for (let j = Math.floor((z - range) / L); j <= Math.ceil((z + range) / L); j++) {
          const s = siteAt(i, j);
          if (s && Math.hypot(s.x - x, s.z - z) <= range) out.push(s);
        }
      return out;
    },
  };
}
export function flattenToSite(h, site, x, z) {
  if (!site) return h;
  const k = 1 - smoothstep(site.r, site.r + site.fade, Math.hypot(x - site.x, z - site.z));
  return k > 0 ? lerp(h, site.h, k) : h;
}

// ------------------------------------------------------------ finds on a coarse grid
// One candidate per F × F cell, present with probability `chance`, placed in the middle 60 % of the cell and snapped
// to a prop-cell centre: two finds are then at least 0.4·F − cell apart. accept(x, z) rejects wet, steep or
// near-site spots (the find is simply absent there).
export function findAt(i, j, seed, { F = 96, cell = 4, chance = 0.62, accept = () => true } = {}) {
  if (hash01(i, j, seed + 701) >= chance) return null;
  const x = (Math.floor((i + 0.2 + 0.6 * hash01(i, j, seed + 702)) * F / cell) + 0.5) * cell;
  const z = (Math.floor((j + 0.2 + 0.6 * hash01(i, j, seed + 703)) * F / cell) + 0.5) * cell;
  if (!accept(x, z)) return null;
  return { i, j, x, z, roll: hash01(i, j, seed + 704) };
}

// ------------------------------------------------------------ names
export const ROOTS = ['Ald', 'Bram', 'Cor', 'Dun', 'Eld', 'Fen', 'Gar', 'Hal', 'Ith', 'Kel', 'Lor', 'Mar', 'Nor', 'Oak',
  'Pen', 'Quil', 'Ros', 'Sel', 'Tor', 'Ul', 'Ver', 'Wyn', 'Ash', 'Brin', 'Cal', 'Thorn'];
export const ENDS = ['wick', 'stead', 'mere', 'holt', 'ford', 'combe', 'garth', 'low', 'den', 'by', 'rest', 'hollow',
  'well', 'moor', 'reach'];
// root + ending; when the root ends with the letter the ending starts with ("Hal" + "low"), step to the next ending,
// so no name reads as a typo.
export function placeName(i, j, seed, { roots = ROOTS, ends = ENDS } = {}) {
  const root = roots[Math.floor(hash01(i, j, seed + 601) * roots.length)];
  let e = Math.floor(hash01(i, j, seed + 602) * ends.length);
  for (let k = 0; k < ends.length && root.at(-1).toLowerCase() === ends[e][0].toLowerCase(); k++) e = (e + 1) % ends.length;
  return root + ends[e];
}
// pattern "{} Hollow": if the base already ends in "hollow" use the fallback ("Caves of {}") so no title says the
// same word twice ("Ashhollow Hollow").
export function titled(base, pattern, fallback) {
  const word = pattern.replace('{}', '').trim().split(/\s+/).at(-1) || '';
  const doubled = word && pattern.trim().endsWith(word) && base.toLowerCase().endsWith(word.toLowerCase());
  return (doubled ? fallback : pattern).replace('{}', base);
}

// ------------------------------------------------------------ stamping structures into prop cells
// cells: array of length cpc², null = empty. A structure wider than a cell is written into every cell its footprint
// (radius `reach`) overlaps, so the per-cell ray march finds it from any neighbouring cell. A cell already taken is a
// conflict: report it (two structures of a site too close), never overwrite silently.
export function stampFootprint(cells, cpc, cell, x0, z0, prop, reach, onConflict = () => {}) {
  let n = 0;
  for (let cj = 0; cj < cpc; cj++) for (let ci = 0; ci < cpc; ci++) {
    const nx = clamp(prop.x, x0 + ci * cell, x0 + (ci + 1) * cell), nz = clamp(prop.z, z0 + cj * cell, z0 + (cj + 1) * cell);
    if (Math.hypot(nx - prop.x, nz - prop.z) >= reach) continue;
    const o = cj * cpc + ci;
    if (cells[o] && cells[o] !== prop) { onConflict(prop, cells[o], ci, cj); continue; }
    cells[o] = prop; n++;
  }
  return n;
}
