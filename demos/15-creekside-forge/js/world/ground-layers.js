// Creekside Forge: ground texture layers, computed on the CPU (Web Worker, or main thread as a fallback).
// Owner: B1 World. Pure functions over one seamless tile, u, v in [0, 1); colours are LINEAR (converted to sRGB when
// packing). Each layer returns { albedo, height (0..1), rough, ao }. Tile sizes in metres are in LAYERS[...].tile.
// Layer order is the order of the texture array (terrain.js samples them by index).
// The mud layer is the dried crust of the mud bank: hierarchical cracks (scenewright-materials recipe
// hierarchical-cracks, matcore.hierCracks, adapted from glsl-studies, MIT): younger cracks stop on older ones, depth and
// width fall by 0.55 per generation, plate edges curl up slightly. Its wet end (toward the water) is made in the
// terrain shader from the same maps (cracks close, albedo darkens, gloss rises), so the two read as one material.
import { fbm, voronoi, hash2, hierCracks, smoothstep, mix, mix3, srgbToLinear, linearToSrgb, clamp01, cavity, sobelNormal } from '../lib/matcore.js';

const L = (r, g, b) => [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
const mod = (a, n) => ((a % n) + n) % n;

/** Leaves lying in Voronoi-like cells: an ellipse per cell with its own angle and size; top-most leaf wins. */
function leaves(u, v, per, seed, fill = 0.85) {
  const x = u * per, y = v * per, ix = Math.floor(x), iy = Math.floor(y);
  let best = -1, bz = -1, bShade = 0, bVein = 0, bRim = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(ix + i, per), cy = mod(iy + j, per);
    if (hash2(cx, cy, seed + 1) > fill) continue;
    const sx = ix + i + hash2(cx, cy, seed + 2), sy = iy + j + hash2(cx, cy, seed + 3);
    const a = hash2(cx, cy, seed + 4) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const L0 = 0.55 + 0.5 * hash2(cx, cy, seed + 5), W0 = L0 * (0.42 + 0.2 * hash2(cx, cy, seed + 6));
    const dx = x - sx, dy = y - sy;
    const al = (dx * ca + dy * sa) / L0, ac = (-dx * sa + dy * ca) / W0;
    // leaf outline: pointed ellipse (width narrows toward both ends)
    const taper = 1 - al * al;
    if (taper <= 0) continue;
    const r = Math.abs(ac) / Math.sqrt(taper);
    if (r > 1) continue;
    const z = hash2(cx, cy, seed + 7);
    if (z > bz) { bz = z; best = hash2(cx, cy, seed + 8); bShade = al; bVein = Math.abs(ac); bRim = r; }
  }
  return { id: best, z: bz, along: bShade, vein: bVein, rim: bRim };
}

function litter(u, v) {
  const mott = fbm(u, v, { per: 3, octaves: 4, seed: 11 });
  const fine = fbm(u, v, { per: 48, octaves: 3, seed: 12 });
  let albedo = mix3(L(0.16, 0.12, 0.085), L(0.24, 0.18, 0.12), mott * 0.7 + fine * 0.3);   // dark humus
  let height = 0.3 + 0.1 * fine, rough = 0.92, ao = 1;
  // two layers of fallen leaves: older (darker, smaller) under fresher (tan, ochre)
  for (const [per, seed, fresh] of [[34, 40, 0], [24, 70, 1]]) {
    const lf = leaves(u, v, per, seed, fresh ? 0.42 : 0.7);
    if (lf.id < 0) continue;
    const pick = lf.id;
    let c = pick < 0.35 ? L(0.36, 0.27, 0.17) : pick < 0.7 ? L(0.29, 0.21, 0.13) : pick < 0.9 ? L(0.4, 0.32, 0.2) : L(0.27, 0.25, 0.16);
    if (!fresh) c = c.map((k) => k * 0.62);
    c = mix3(c, albedo, 0.25 * (1 - fresh));                          // older leaves soak up the humus colour
    const vein = 1 - smoothstep(0.0, 0.06, lf.vein);
    c = c.map((k) => k * (0.85 + 0.15 * fine) * (1 - 0.25 * vein));
    const curl = 0.04 * (lf.rim * lf.rim) + 0.02 * (1 - lf.rim);
    albedo = c; height = 0.55 + 0.15 * fresh + curl - 0.02 * vein; rough = 0.78 + 0.1 * fine;
  }
  // conifer needles and twigs
  const needles = fbm(u, v, { per: 2, octaves: 2, seed: 13 }) > 0.45 ? 1 : 0;
  const tn = needles * (1 - smoothstep(0.03, 0.07, Math.abs(fbm(u, v, { per: 32, octaves: 2, seed: 15 }) - 0.5)));
  if (tn > 0.5) { albedo = L(0.3, 0.2, 0.11); height = Math.max(height, 0.62); rough = 0.8; }
  // a little moss in hollows
  const moss = smoothstep(0.62, 0.72, fbm(u, v, { per: 4, octaves: 3, seed: 16 })) * (height < 0.5 ? 1 : 0.3);
  albedo = mix3(albedo, L(0.3, 0.34, 0.16), moss * 0.8);
  return { albedo, height, rough, ao };
}

function moss(u, v) {
  const cush = voronoi(u, v, { per: 14, seed: 21 });
  const dome = 1 - smoothstep(0.0, 0.9, cush.f1);
  const fine = fbm(u, v, { per: 96, octaves: 2, seed: 22 });
  const tuft = fbm(u, v, { per: 24, octaves: 3, seed: 23 });
  const hue = fbm(u, v, { per: 3, octaves: 3, seed: 24 });
  let albedo = mix3(L(0.27, 0.31, 0.15), L(0.36, 0.38, 0.17), hue);               // olive to yellow-green
  albedo = mix3(albedo, L(0.2, 0.24, 0.12), smoothstep(0.55, 0.8, cush.id) * 0.6);   // darker cushions
  albedo = albedo.map((k) => k * (0.75 + 0.35 * fine) * (0.85 + 0.3 * dome));
  // brown tips and bare patches of soil between cushions
  const bare = smoothstep(0.7, 0.95, cush.f1) * smoothstep(0.5, 0.7, tuft);
  albedo = mix3(albedo, L(0.2, 0.15, 0.1), bare * 0.7);
  return { albedo, height: 0.35 + 0.35 * dome + 0.12 * fine + 0.1 * tuft - 0.2 * bare, rough: 0.88, ao: 1 };
}

function path(u, v) {
  const mott = fbm(u, v, { per: 4, octaves: 4, seed: 31 });
  const fine = fbm(u, v, { per: 64, octaves: 3, seed: 32 });
  let albedo = mix3(L(0.3, 0.25, 0.19), L(0.38, 0.32, 0.25), mott);
  albedo = albedo.map((k) => k * (0.9 + 0.2 * fine));
  let height = 0.45 + 0.05 * mott + 0.04 * fine, rough = 0.82 - 0.08 * mott;
  // pebbles pressed into the earth
  const p = voronoi(u, v, { per: 26, seed: 33 });
  if (p.id < 0.35) {
    const rad = 0.18 + 0.2 * hash2(Math.floor(p.id * 1e6), 1, 34);
    const m = 1 - smoothstep(rad * 0.75, rad, p.f1);
    const g = 0.17 + 0.1 * hash2(Math.floor(p.id * 1e6), 2, 34);   // round 2: close to the earth, not white dots
    albedo = mix3(albedo, L(g, g * 0.97, g * 0.92), m);
    height = mix(height, 0.52 + 0.1 * Math.sqrt(Math.max(0, 1 - (p.f1 / rad) ** 2)), m);
    rough = mix(rough, 0.6, m);
  }
  // scuffs: fine grooves along one direction
  const sc = fbm(u, v, { per: [6, 60], octaves: 2, seed: 35 });
  height -= 0.03 * smoothstep(0.6, 0.8, sc);
  return { albedo, height, rough, ao: 1 };
}

function silt(u, v) {
  const mott = fbm(u, v, { per: 3, octaves: 4, seed: 41 });
  const fine = fbm(u, v, { per: 80, octaves: 2, seed: 42 });
  let albedo = mix3(L(0.3, 0.27, 0.22), L(0.36, 0.33, 0.27), mott);
  albedo = albedo.map((k) => k * (0.88 + 0.24 * fine));
  let height = 0.35 + 0.06 * mott + 0.05 * fine, rough = 0.85;
  // rounded creek pebbles and gravel in three sizes (round 2: the critic read them as white polka dots): sizes vary per
  // pebble, albedo close to the silt (washed stones of the same rock), low contrast, a few darker and a few warmer
  for (const [per, seed, share] of [[12, 45, 0.18], [24, 43, 0.32], [50, 44, 0.35]]) {
    const p = voronoi(u, v, { per, seed, jitter: 0.8 });
    if (p.id > share) continue;
    const hid = Math.floor(p.id * 1e6);
    const rad = 0.18 + 0.3 * hash2(hid, 4, seed);
    if (p.f1 > rad) continue;
    const dome = Math.sqrt(Math.max(0, 1 - (p.f1 / rad) ** 2));
    const g = 0.2 + 0.1 * hash2(hid, 2, seed);
    const tint = hash2(hid, 3, seed) - 0.5;
    const pc = L(g * (1 + 0.12 * tint), g, g * (1 - 0.14 * tint)).map((k) => k * (0.88 + 0.12 * dome));
    const edgeSoft = smoothstep(rad, rad * 0.8, p.f1);              // silt half-covers the pebble rim
    albedo = mix3(albedo, pc, edgeSoft);
    height = Math.max(height, 0.4 + 0.35 * dome * (per === 12 ? 1.2 : per === 24 ? 1 : 0.6));
    rough = mix(rough, 0.6, edgeSoft);
  }
  return { albedo, height, rough, ao: 1 };
}

// Dried mud: 20 cm plates (6 per 1.2 m tile), 3 generations. Albedo: pale dried crust, darker damp substrate in the
// gen-1 floors; height carries plates, crack depth by generation and the slight curl of plate edges.
export const MUD_CRACKS = { per: 6, gens: 3, genScale: 2.5, width: 0.034, softness: 0.5, curl: 0.32, warp: 0.22, young: 0.45, seed: 7 };
function mud(u, v) {
  const c = hierCracks(u, v, MUD_CRACKS);
  const mott = fbm(u, v, { per: 3, octaves: 3, seed: 51 });
  const fine = fbm(u, v, { per: 96, octaves: 2, seed: 52 });
  const plate = 0.9 + 0.2 * hash2(Math.floor(c.plate * 1e6), 5, 53);       // each plate dried a little differently
  let albedo = mix3(L(0.47, 0.41, 0.33), L(0.54, 0.47, 0.38), mott).map((k) => k * plate * (0.92 + 0.12 * fine));
  // round 5 (materials critic): crack darkness by generation: the first cracks wide and dark (damp substrate in their
  // floors), later ones thinner and lighter (shallow, the crust shows through); plate rims next to the older cracks lift
  // (curl 0.24 -> 0.32) and dry paler than the plate centres
  const open = c.crack > 0 ? clamp01(c.crack / (c.gen === 1 ? 1 : c.gen === 2 ? 0.55 : 0.3)) : 0;
  const crackCol = c.gen === 1 ? L(0.14, 0.105, 0.075) : c.gen === 2 ? L(0.26, 0.21, 0.16) : L(0.34, 0.29, 0.22);
  const crackAmt = c.gen === 1 ? 1 : c.gen === 2 ? 0.7 : 0.45;
  const floor = c.gen === 1 && c.crack > 0.55 ? 1 : 0;
  albedo = mix3(albedo, crackCol, Math.max(open * crackAmt, floor * 0.6));
  const rim = Math.exp(-Math.min(c.e[0], c.e[1] ?? Infinity) / 0.1) * (c.crack > 0.02 ? 0 : 1);
  albedo = albedo.map((k) => k * (1 + 0.18 * rim));
  const height = clamp01(0.62 + 0.36 * c.height + 0.02 * fine);
  return { albedo, height, rough: 0.9 + 0.06 * c.crack, ao: 1 };
}

export const LAYERS = {
  litter: { index: 0, tile: 2.0, surf: litter, bump: 5 },
  moss: { index: 1, tile: 1.5, surf: moss, bump: 4 },
  path: { index: 2, tile: 2.0, surf: path, bump: 5 },
  silt: { index: 3, tile: 1.5, surf: silt, bump: 6 },
  mud: { index: 4, tile: 1.2, surf: mud, bump: 9 },
};
export const LAYER_NAMES = Object.keys(LAYERS);

/** Rows y0..y1 of a layer: Float32Array of 6 channels per texel (r, g, b linear, height, rough, ao). */
export function layerRows(name, size, y0, y1) {
  const f = LAYERS[name].surf, out = new Float32Array((y1 - y0) * size * 6);
  let k = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < size; x++) {
    const s = f((x + 0.5) / size, (y + 0.5) / size);
    out[k++] = s.albedo[0]; out[k++] = s.albedo[1]; out[k++] = s.albedo[2];
    out[k++] = s.height; out[k++] = s.rough; out[k++] = s.ao;
  }
  return out;
}

/**
 * Pack a full layer (6 channels per texel) into two RGBA8 images for the texture arrays:
 * A = albedo sRGB + height, B = normal x, y (0.5 + 0.5 n) + roughness + AO (cavity AO from height).
 */
export function packLayer(name, size, data) {
  const n = size * size, h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = data[i * 6 + 3];
  const cav = cavity(h, size, size, Math.max(1, Math.round(3 * size / 512)));
  const nrm = sobelNormal(h, size, size, LAYERS[name].bump * size / 512);
  const A = new Uint8Array(n * 4), B = new Uint8Array(n * 4);
  const b8 = (x) => Math.round(clamp01(x) * 255);
  for (let i = 0; i < n; i++) {
    A[i * 4] = b8(linearToSrgb(data[i * 6])); A[i * 4 + 1] = b8(linearToSrgb(data[i * 6 + 1])); A[i * 4 + 2] = b8(linearToSrgb(data[i * 6 + 2]));
    A[i * 4 + 3] = b8(h[i]);
    B[i * 4] = b8(nrm[i * 3] * 0.5 + 0.5); B[i * 4 + 1] = b8(nrm[i * 3 + 1] * 0.5 + 0.5);
    B[i * 4 + 2] = b8(Math.max(0.03, data[i * 6 + 4])); B[i * 4 + 3] = b8(data[i * 6 + 5] * (1 - 0.6 * cav[i]));
  }
  return { A, B };
}
