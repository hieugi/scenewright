// Biomes: a warped Voronoi field over the tile grid, a few biomes fixed around the start so every one is a short walk
// away, smooth weights for blending across borders (scenewright-procedural variants.md §12, wfc.md §6). Pure functions of the
// tile coordinates and the seed, so the world, the ground shader and the look agree and regenerate identically.
import * as THREE from 'three';
import { hash2 } from './lib/wfc.js';

export const BIOMES = ['farm', 'pine', 'snow', 'desert', 'jungle', 'spring'];   // round 9: tropical rainforest, spring blossom wood
export const NB = BIOMES.length;
const PITCH = 10;         // tiles between biome sites
const JITTER = 0.35;      // site jitter (fraction of the pitch)
const WARP = 2.6;         // domain warp amplitude (tiles) so borders wander
const SOFT = 0.9;         // border softness (tiles): weights exp(-(d - dmin) / SOFT)
// fixed sites around the start (site grid coords -> biome): farm at the start, the others one site away
// round 5: pine and desert never touch (critics r4: cacti at the edge of the pine wood): the fixed ring keeps them two
// columns apart, and a random site that would border the other one becomes farmland (a buffer biome)
// round 9: the spring wood takes the south-east site, the rainforest the site east of the pine wood (two columns from the
// snow, which it must not border); every one of the six is at most two sites (~20 tiles) from the start
const FIXED = { '0,0': 0, '1,0': 1, '1,-1': 1, '0,-1': 2, '-1,-1': 2, '-1,0': 3, '-1,1': 3, '0,1': 0, '1,1': 5, '2,0': 4 };
// biome -> the biomes it must not border (a random site that would becomes farmland, the buffer biome): pine/desert
// (round 5), rainforest/snow and spring/desert (round 9)
const CLASH = { 1: [3], 3: [1, 5], 2: [4], 4: [2], 5: [3] };

const h01 = (x, z, s) => hash2(x | 0, z | 0, s) / 4294967296;
function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = h01(xi, zi, s), b = h01(xi + 1, zi, s), c = h01(xi, zi + 1, s), d = h01(xi + 1, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function createBiomes(seed) {
  const siteCache = new Map();
  const rawB = (i, j) => FIXED[i + ',' + j] ?? Math.floor(h01(i, j, seed + 101) * BIOMES.length);
  function site(i, j) {
    const k = i + ',' + j; let s = siteCache.get(k); if (s) return s;
    let b = rawB(i, j);
    if (FIXED[k] === undefined && CLASH[b] !== undefined) {
      for (let dj = -1; dj <= 1 && b; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && CLASH[b].includes(rawB(i + di, j + dj))) { b = 0; break; }
    }
    const jx = (h01(i, j, seed + 103) - 0.5) * 2 * JITTER, jz = (h01(i, j, seed + 107) - 0.5) * 2 * JITTER;
    s = { x: (i + 0.5 + (FIXED[k] !== undefined ? 0 : jx)) * PITCH - PITCH / 2, z: (j + 0.5 + (FIXED[k] !== undefined ? 0 : jz)) * PITCH - PITCH / 2, b };
    if (siteCache.size > 4000) siteCache.clear(); siteCache.set(k, s); return s;
  }
  /** Weights of the NB biomes at a point in TILE units (x, z continuous). Returns [w0..w5] summing to 1. */
  function weights(x, z, out = new Array(NB).fill(0)) {
    const wx = x + (vnoise(x / 12, z / 12, seed + 11) - 0.5) * 2 * WARP, wz = z + (vnoise(x / 12 + 7.3, z / 12 - 2.1, seed + 13) - 0.5) * 2 * WARP;
    const ci = Math.floor((wx + PITCH / 2) / PITCH), cj = Math.floor((wz + PITCH / 2) / PITCH), d = new Array(NB).fill(Infinity);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const s = site(ci + di, cj + dj), dd = Math.hypot(wx - s.x, wz - s.z); if (dd < d[s.b]) d[s.b] = dd; }
    const dmin = Math.min(...d); let sum = 0;
    for (let b = 0; b < NB; b++) { out[b] = d[b] === Infinity ? 0 : Math.exp(-(d[b] - dmin) / SOFT); sum += out[b]; }
    for (let b = 0; b < NB; b++) out[b] /= sum;
    return out;
  }
  const _w = new Array(NB).fill(0);
  /** Dominant biome index at a tile point. */
  function at(x, z) { weights(x, z, _w); let best = 0; for (let b = 1; b < NB; b++) if (_w[b] > _w[best]) best = b; return best; }
  /** Biome picked at random by its weight (per piece), so borders mix pieces instead of drawing a line. */
  function sample(x, z, r) { weights(x, z, _w); let acc = 0; for (let b = 0; b < NB; b++) { acc += _w[b]; if (r < acc) return b; } return NB - 1; }
  /** Centre (tile units) of the nearest site of biome `b`, searching outward from the start. */
  function nearest(b) { for (let r = 0; r < 6; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const s = site(i, j); if (s.b === b) return s; } return site(0, 0); }

  // ground: an RGBA texture of weights around the traveller, one texel per tile, re-centred every few tiles
  // (RGBA = farm, pine, snow, desert; round 9: a second texture carries the rainforest and spring weights in R, G)
  const N = 64, data = new Uint8Array(N * N * 4), tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat), data2 = new Uint8Array(N * N * 4), tex2 = new THREE.DataTexture(data2, N, N, THREE.RGBAFormat);
  for (const t of [tex, tex2]) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; }
  let ox = Infinity, oz = Infinity;
  function centre(tx, tz, T, U) {
    const cx = Math.floor(tx) - N / 2, cz = Math.floor(tz) - N / 2;
    if (Math.abs(cx - ox) < 8 && Math.abs(cz - oz) < 8) return false;
    ox = cx; oz = cz;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { weights(cx + i + 0.5, cz + j + 0.5, _w); const k = (j * N + i) * 4; for (let b = 0; b < 4; b++) data[k + b] = Math.round(_w[b] * 255); data2[k] = Math.round(_w[4] * 255); data2[k + 1] = Math.round(_w[5] * 255); }
    tex.needsUpdate = true; tex2.needsUpdate = true;
    U.uBiomeTex.value = tex; U.uBiomeTex2.value = tex2; U.uBiomeOrigin.value.set(cx * T, cz * T); U.uBiomeSize.value = N * T;   // texel centres sit at tile centres
    return true;
  }
  /** Clashing sites (pine/desert, rainforest/snow, spring/desert) that border each other within `r` sites (must be 0). */
  function clashes(r = 12) { let n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const b = site(i, j).b; if (CLASH[b] === undefined) continue; for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) if (CLASH[b].includes(site(i + di, j + dj).b)) n++; } return n; }
  /** Share of each biome among the sites within `r` of the start (review). */
  function census(r = 12) { const c = new Array(NB).fill(0); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) c[site(i, j).b]++; return c; }
  return { weights, at, sample, nearest, centre, tex, tex2, PITCH, clashes, census };
}

// ---------------------------------------------------------------- look per biome (day), blended by weight at the traveller
// leak = shadow colour (shadows.md §13), hemi sky / ground, key colour and strength, grade tint, exposure
export const LOOK = [
  { leak: [0.70, 0.43, 0.24], sky: 0xffe9cc, gnd: 0xb08a52, key: 0xfff0d8, k: 1.9, tint: [1.0, 1.0, 1.0], exp: 0.8 },     // farm: warm orange shadows
  { leak: [0.48, 0.40, 0.28], sky: 0xe8ecd0, gnd: 0x6f6a3e, key: 0xfff2dc, k: 1.75, tint: [0.98, 1.0, 0.96], exp: 0.84 },  // pine: deep moss, cooler
  { leak: [0.56, 0.62, 0.78], sky: 0xeef2ff, gnd: 0xb8c0cc, key: 0xfff6ec, k: 1.7, tint: [0.98, 1.0, 1.05], exp: 0.66 },   // snow: lilac-blue shadows, bright page
  { leak: [0.80, 0.50, 0.28], sky: 0xfff0d6, gnd: 0xc89a60, key: 0xffecd0, k: 2.05, tint: [1.04, 1.0, 0.92], exp: 0.74 },  // desert: hot amber shadows
  // round 9: rainforest: filtered canopy light (a softer key), humid green-teal shadows, a pale green mist in the distance
  { leak: [0.30, 0.46, 0.34], sky: 0xe6f2d8, gnd: 0x4a6a32, key: 0xfff4d6, k: 1.55, tint: [0.97, 1.02, 0.96], exp: 0.9, mist: 0.42 },
  // round 9: spring wood: soft rose-lilac shadows, a fresh light-green ground, bright and clean
  { leak: [0.74, 0.54, 0.60], sky: 0xfff2f4, gnd: 0x9ab872, key: 0xfff8ee, k: 1.8, tint: [1.02, 1.0, 1.01], exp: 0.72, mist: 0.1 },
];
for (const L of LOOK) L.mist ??= 0;
// what each biome grows (tile contents in world.js read these)
export const FLORA = [
  { trees: ['tree', 'tree2', 'tree3', 'tree4', 'tree5', 'pine', 'pine2'], fill: ['bush', 'bush2', 'bush3', 'bush4', 'flowers', 'flowers2', 'tuft', 'tuft', 'grass', 'rock2', 'mushroom', 'stump', 'log', 'rock'], low: ['tuft', 'tuft', 'flowers', 'flowers2', 'grass', 'rock2', 'bush2'], anchors: ['bush', 'tree3', 'rock', 'stump', 'bush3', 'hive', null], house: 'house', creature: 'sheep', rare: 'scrap' },
  { trees: ['pine', 'pine3', 'pine3', 'pine2', 'pine4', 'birch', 'tree3', 'tree5'], fill: ['fern', 'fern', 'mushroom', 'mushroom2', 'log', 'stump', 'rock', 'bush', 'woodpile', 'tuft'], low: ['fern', 'tuft', 'mushroom', 'mushroom2', 'rock2', 'grass'], anchors: ['pine3', 'stump', 'woodpile', 'rock', 'birch', null], house: 'house', creature: 'fox', rare: 'scrap' },
  { trees: ['snowpine', 'snowpine', 'snowpine2', 'birch'], fill: ['snowbush', 'snowbush', 'snowrock', 'log', 'woodpile', 'stump', 'snowman'], low: ['snowrock', 'snowbush', 'stump'], anchors: ['snowpine2', 'snowman', 'sled', 'woodpile', 'snowrock', null], house: 'house_snow', creature: 'hare', rare: 'scrap' },
  { trees: ['cactus', 'cactus', 'cactus2', 'palm'], fill: ['scrub', 'scrub', 'cactus2', 'rock2', 'mesa', 'dune', 'flowers2'], low: ['scrub', 'rock2', 'cactus2', 'dune'], anchors: ['mesa', 'cactus', 'dune', 'rock', null], house: 'house_adobe', creature: 'camel', rare: 'scrap' },
  // round 9 (user): rainforest: giant old trees with buttress roots, broad layered crowns, palms, tree ferns, banana and
  // papaya with fruit, monstera and elephant-ear understory, a carpet of grasses and ferns, heliconia, hibiscus and
  // orchids; no houses (FB.house null), no street lamps, trails instead of roads, streams but no ponds
  { trees: ['jgiant', 'jtree', 'jtree2', 'jtree', 'palm', 'treefern', 'banana', 'papaya'], fill: ['monstera', 'monstera', 'jfern', 'heliconia', 'jflower', 'jgrass', 'jgrass', 'jrock', 'banana', 'treefern', 'fern'], low: ['jgrass', 'jgrass', 'jfern', 'jflower', 'jrock', 'heliconia', 'fern'], anchors: ['jgiant', 'jrock', 'heliconia', 'monstera', 'treefern', null], house: null, creature: 'frog', rare: 'scrap' },
  // round 9 (user): spring blossom wood: cherry (pink and white), peach, magnolia, young light-green trees, flowering
  // shrubs, many flower beds (tulips, daisies, wildflowers); cottages like the farm and pine villages, rivers and ponds
  { trees: ['cherry', 'cherry', 'cherryw', 'peach', 'magnolia', 'sprtree', 'sprtree', 'birch'], fill: ['spbush', 'spbush2', 'tulips', 'daisies', 'flowers', 'flowers2', 'tulips', 'tuft', 'grass', 'rock', 'stump', 'hive'], low: ['tulips', 'daisies', 'flowers', 'flowers2', 'tuft', 'grass', 'spbush'], anchors: ['cherry', 'spbush', 'tulips', 'spbush2', 'hive', 'rock', null], house: 'house', creature: 'lamb', rare: 'scrap' },
];
// soft WFC weights per biome (wfc.md §6): what tiles a biome favours; connector tiles are never banned by the solver
// round 9: the rainforest is mostly forest with few clearings, no houses and no ponds (a pond or house tile that still
// lands there is grown over: world.js); the spring wood is a village land with ponds and many clearings for flowers
export const TILE_W = {
  forest: [1, 4.0, 1.4, 0.3, 5.0, 1.1], house: [1, 0.45, 1.0, 0.7, 0.04, 1.1], pond: [0.5, 0.55, 0.55, 0.45, 0.03, 0.85], meadow: [1, 0.35, 1, 1.3, 0.45, 1.35],
};
export const blendColor = (ws, key, out = new THREE.Color()) => { out.setRGB(0, 0, 0); const c = new THREE.Color(); ws.forEach((w, b) => { const v = LOOK[b][key]; if (Array.isArray(v)) c.setRGB(...v); else c.set(v); out.r += c.r * w; out.g += c.g * w; out.b += c.b * w; }); return out; };
export const blendNum = (ws, key) => ws.reduce((a, w, b) => a + LOOK[b][key] * w, 0);
