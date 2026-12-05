// Level 2 texel-art layers, appended after the 11 base layers of lib/texel-textures.js (same encoding: RGB = albedo
// multiplier × 127.5, A = height). Every noise period divides 64, so each layer tiles (scenewright-materials texel-art-textures).
//   11 moss   soft cushion clumps with a few bright tips (night meadow ground)
//   12 flag   irregular flagstones, mossy green joints, per-stone value jitter (paths, plazas)
//   13 tile   barrel-tile grain: lit crown stripe every 8 texels, course line every 16 rows (roof tiles)
//   14 dstone big dark stone blocks, chipped lit top edge (platform walls, cottage)
//   15 plank  horizontal boards with grain along x (door, chest, bed edges)
//   16 leaf   small leaf cells, lit top-left, dark gaps (big tree blobs)
//   17 hedge  dense trimmed small-leaf mass: tiny overlapping leaves, each lit on its top edge, deep gaps (hedges, shrubs)
//   18 needle pine needle tufts: short slanted strokes in rows, lit tips, dark between tufts (cone pines)
import { h2, pnoise2, pfbm, TEXEL_SIZE } from '../lib/texel-textures.js';

export const L2_LAYERS = ['moss', 'flag', 'tile', 'dstone', 'plank', 'leaf', 'hedge', 'needle'];
export const L2L = { moss: 11, flag: 12, tile: 13, dstone: 14, plank: 15, leaf: 16, hedge: 17, needle: 18 };

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** base = makeTexelLayers() output → a new { data, layers, size } with the level-2 layers appended. */
export function withL2Layers(base, seed = 21) {
  const N = TEXEL_SIZE, L0 = base.layers.length, L = L0 + L2_LAYERS.length, data = new Uint8Array(N * N * 4 * L);
  data.set(base.data);
  const S = Math.imul(seed | 0, 7919), H = (x, y, s) => h2(x, y, s + S), P = (x, y, px, py, s) => pnoise2(x, y, px, py, s + S);
  const F = (x, y, per, s, oct) => pfbm(x, y, per, s + S, oct);
  const put = (layer, x, y, r, g, b, h) => {
    const i = (((L0 + layer) * N + y) * N + x) * 4;
    data[i] = clamp(r * 127.5, 0, 255); data[i + 1] = clamp(g * 127.5, 0, 255); data[i + 2] = clamp(b * 127.5, 0, 255); data[i + 3] = clamp(h * 255, 0, 255);
  };
  // wrapped Voronoi helpers (sites on a jittered grid of g×g cells)
  const sitesOf = (g, s) => { const out = [], cs = N / g; for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) out.push([(i + 0.15 + 0.7 * H(i, j, s)) * cs, (j + 0.15 + 0.7 * H(i, j, s + 1)) * cs, H(i, j, s + 2), H(i, j, s + 3)]); return out; };
  const vor = (sites, x, y, ax = 1, ay = 1) => {
    let d1 = 1e9, d2 = 1e9, s1 = null;
    for (const s of sites) { let dx = Math.abs(x + 0.5 - s[0]), dy = Math.abs(y + 0.5 - s[1]); if (dx > N / 2) dx = N - dx; if (dy > N / 2) dy = N - dy; const d = Math.sqrt(dx * dx * ax + dy * dy * ay); if (d < d1) { d2 = d1; d1 = d; s1 = s; } else if (d < d2) d2 = d; }
    return { d1, d2, s: s1 };
  };
  const flagSites = sitesOf(4, 201), leafSites = sitesOf(10, 211), mossSites = sitesOf(16, 221), hedgeSites = sitesOf(16, 281);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    { // moss: cushion clumps (Voronoi domes) over a soft fbm, darker crevices, rare bright tips
      const v = vor(mossSites, x, y), dome = smooth(0, 4.5, v.d2 - v.d1), n = F(x / 8, y / 8, 8, 231, 3), tip = H(x, y, 233);
      const blot = F(x / 16, y / 16, 4, 237, 2);                                    // texture-scale mottling (2-3 blotches per tile)
      let m = 0.8 + 0.16 * dome + 0.34 * (n - 0.5) + (v.s[2] - 0.5) * 0.14 + (H(x, y, 235) - 0.5) * 0.1 - 0.16 * smooth(0.5, 0.7, blot), h = 0.3 + 0.3 * dome + 0.3 * n;
      if (v.d2 - v.d1 < 0.9) { m -= 0.12; h -= 0.1; }                              // dark crevice between cushions
      if (tip > 0.97 && dome > 0.5) { m += 0.24; h += 0.2; }
      put(0, x, y, m * 0.96, m, m * 1.02, h);
    }
    { // flag: big irregular stones, 1-texel dark joint, per-stone tone and a faint speckle
      const v = vor(flagSites, x, y, 1, 1.25), e = v.d2 - v.d1, n = P(x / 2, y / 2, 32, 32, 241) - 0.5;
      let m, h, jr = 1, jg = 1, jb = 1.03;
      // r2-B: moss in the joints (green-tinted, a little wider in patches), stronger per-stone value jitter
      const mj = F(x / 16, y / 16, 4, 245, 2), jw = 1.3 + 0.9 * smooth(0.55, 0.75, mj);
      if (e < jw) { m = 0.42 + n * 0.1; h = 0.05; jr = 0.62; jg = 1.18; jb = 0.8; }
      else { const dome = smooth(jw, 5, e); m = 0.72 + 0.42 * v.s[2] + n * 0.14 + dome * 0.06; h = 0.35 + 0.45 * dome + n * 0.1; if (e < jw + 1) m += 0.07; }
      // r3-B: plaza variety: per-stone warm / cool / mossy tint, a few moss blots and dark stains inside the stones
      if (e >= jw) {
        const tt = v.s[3], blot = F(x / 8, y / 8, 8, 247, 3);
        if (tt < 0.25) { jr = 1.07; jg = 1.0; jb = 0.9; } else if (tt < 0.5) { jr = 0.92; jg = 0.98; jb = 1.08; } else if (tt < 0.62) { jr = 0.86; jg = 1.06; jb = 0.88; }
        if (blot > 0.68) { const k = smooth(0.68, 0.8, blot); jr *= 1 - 0.3 * k; jg *= 1 + 0.06 * k; jb *= 1 - 0.22 * k; m *= 1 - 0.12 * k; }
        else if (blot < 0.25) m *= 0.86;
      }
      put(1, x, y, m * jr, m * jg, m * jb, h);
    }
    { // tile: barrel tiles 8 texels wide; crown lit, valleys dark; course line every 16 rows, staggered per course
      const row = Math.floor(y / 16), ox = (row & 1) ? 4 : 0, lx = (x + ox) % 8, ly = y % 16, id = H(Math.floor((x + ox) / 8) % 8, row, 251);
      const crown = 1 - Math.abs(lx - 3.5) / 3.5, n = P(x / 2, y / 2, 32, 32, 253) - 0.5;
      let m = 0.62 + 0.5 * crown * crown + (id - 0.5) * 0.18 + n * 0.1, h = 0.2 + 0.7 * crown;
      if (ly === 15) { m *= 0.55; h = 0.05; } else if (ly === 14) m *= 0.8; else if (ly === 0) m += 0.1;
      put(2, x, y, m * 1.04, m, m * 0.95, h);
    }
    { // dark stone: rough block face without joints (the blocks are geometry): fbm relief, pits, chipped flakes
      const n = F(x / 8, y / 8, 8, 263, 4), n2 = F(x / 16, y / 16, 4, 267, 2), sp = H(x, y, 265), fl = P(x / 4, y / 4, 16, 16, 269);
      let m = 0.74 + 0.36 * (n - 0.5) + 0.2 * (n2 - 0.5), h = 0.45 + 0.45 * n;
      if (fl > 0.72) { m += 0.1; h += 0.12; } else if (fl < 0.22) { m -= 0.08; h -= 0.1; }
      if (sp > 0.975) { m -= 0.2; h -= 0.3; } else if (sp < 0.02) m += 0.14;
      put(3, x, y, m, m * 1.01, m * 1.05, h);
    }
    { // plank: 8-texel horizontal boards, grain along x, a butt joint per board
      const pl = Math.floor(y / 8), ly = y % 8, id = H(pl, 0, 271), grain = P(x / 8, y * 1.25, 8, 80, 272 + pl);
      let m = 0.8 + 0.26 * id + (grain - 0.5) * 0.3, h = 0.55 + grain * 0.25;
      const joint = Math.floor(8 + id * 48);
      if (ly === 0 || x === joint) { m = 0.42; h = 0.1; } else if (ly === 1) m += 0.07; else if (ly === 7) m -= 0.08;
      put(4, x, y, m * 1.03, m, m * 0.95, h);
    }
    { // leaf: small rounded leaf cells, lit toward the top-left of each cell, dark gaps between leaves
      const v = vor(leafSites, x, y), e = v.d2 - v.d1, dx = x + 0.5 - v.s[0], dy = y + 0.5 - v.s[1];
      const lit = clamp(0.5 + (dy - dx * 0.5) * 0.11, 0, 1);                      // texture rows grow with world height: lit on each leaf's top
      let m = 0.6 + 0.55 * lit + (v.s[2] - 0.5) * 0.24, h = 0.3 + 0.6 * smooth(0, 3, e);
      if (e < 0.9) { m = 0.3; h = 0.05; } else if (v.s[3] > 0.86 && lit > 0.55) m += 0.18;   // a few bright leaf tips
      put(5, x, y, m * 0.97, m, m * 0.9, h);
    }
    { // hedge: 16×16 jittered tiny leaves (4 texels), overlapping scales lit along their upper edge, deep dark gaps
      const v = vor(hedgeSites, x, y, 1, 1.4), e = v.d2 - v.d1, dy = y + 0.5 - v.s[1], dx = x + 0.5 - v.s[0];
      const lit = clamp(0.55 + dy * 0.22 - dx * 0.05, 0, 1), n = F(x / 16, y / 16, 4, 285, 2);
      let m = 0.62 + 0.5 * lit + (v.s[2] - 0.5) * 0.22 + (n - 0.5) * 0.3, h = 0.35 + 0.5 * smooth(0, 2, e) + 0.15 * lit;
      if (e < 0.7) { m = 0.28 + 0.1 * n; h = 0.04; }
      if (v.s[3] > 0.9 && lit > 0.5) m += 0.2;
      put(6, x, y, m * 0.95, m, m * 0.88, h);
    }
    { // needle: tufts in staggered rows of 8; each tuft is slanted strokes, lit at the tip (top), dark at the root
      const row = Math.floor(y / 8), ox = (row & 1) ? 4 : 0, lx = (x + ox) % 8, ly = y % 8, id = H(Math.floor((x + ox) / 8), row, 291);
      const stroke = ((lx + ly * 0.5 + id * 3) % 2.5) < 1.1 ? 1 : 0, tip = ly / 7;
      let m = 0.4 + 0.52 * tip + 0.22 * stroke + (id - 0.5) * 0.18 + (H(x, y, 293) - 0.5) * 0.08, h = 0.25 + 0.55 * tip * (0.6 + 0.4 * stroke);
      if (ly === 0) { m *= 0.62; h = 0.05; }
      put(7, x, y, m * 0.94, m, m * 0.96, h);
    }
  }
  return { data, layers: base.layers.concat(L2_LAYERS), size: N };
}
