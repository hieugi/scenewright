// Level 2 "Moonlit Garden" layout (?map=level2): road spline, corridor, tight verges at the traps, obstacles, dressing
// placement (calls the look builders of l2-ground / l2-plants / l2-trees / l2-garden / l2-water), encounters, trap
// slots, checkpoints, arena, goal, lights, views, and the level-2 layout checks. Returns the same world API as level 1
// (world.js header), so game, monsters, traps, camera, fx and the check API run unchanged.
//
// Road space as level 1: a = up the screen (toward the cottage), b = to the right; x = (b - a)/√2, z = (-a - b)/√2.
// The garden island of l2-garden.js is built at its fixed layout (LAY.island a 9..21, b -18..-4, stairs a 5.2..9), so the
// road is laid out backwards from it: the cottage door is at a ≈ 15.6, b = -11, the start (ferry landing) at a ≈ -212.
//   landing   a -215..-196  ferry dock, paved landing, lamps, checkpoint 0
//   meadow    a -196..-141  moss meadow, plume bands curving round two clearings, golden grass, pines
//   causeway  a -141..-89   reed-lined causeway, the pond on the right with the low moon (checkpoint 1 at its start)
//   hedge     a  -89..-32   "Hedge Walk": a 6 u lane between hedges, rock walls, a slope and the water; every trap
//   terraces  a  -32..-16   lavender terraces stepping up on the left, lamps along the path (checkpoint 2, then 3)
//   court     a  -16..5.5   bridge, courtyard gate, paved courtyard = boss arena (golem / Moss Warden)
//   garden    a  5.5..16    stairs, garden gate, paved path, cottage door = goal
import * as THREE from 'three';
import { G, clamp, lerp, smooth } from '../state.js';
import { Soup, L, fbm, vnoise, mixC, mulC } from '../soup.js';
import { MAT } from '../look.js';
import { worldToScreen } from '../render.js';
import { attachObstacles } from '../world.js';
import { LAY, P2, toW, toAB, rngOf } from './l2-common.js';
import { L2L } from './l2-texels.js';
import { plant, buildPlants, scatterPetals } from './l2-plants.js';
import { mossColAt, sproutDrifts, rockWall, edgeSpill, puddle } from './l2-ground.js';
import { conePine, bigTree, hedge, shrub } from './l2-trees.js';
import { buildGarden, chest, BEDS } from './l2-garden.js';
import { buildWater } from './l2-water.js';

const SQ = Math.SQRT1_2, TAU = Math.PI * 2;
const I = LAY.island, ST = LAY.stairs, WATER = LAY.water, BED_Y = -1.8;
// lattice (terrain mesh and heightAt share it: 1 u cells, diagonal p00–p11) and the 0.5 u query grid
const LAT = { a0: -224, a1: 32, b0: -44, b1: 44 };
const COURT = { a0: -11.5, a1: 5.5, b0: -20, b1: -2 };          // paved courtyard (boss arena), y = 0
const ARENA = { a: -3, b: -11, r: 8.5 };
const DOCK = { a0: -215.5, a1: -206.5, hb: 2.0, y: 0.12 };       // ferry dock deck, b = 0
const BRIDGE = { a0: -15.8, a1: -11.2, b: -11, hb: 2.1, y: 0.12 };
const LANDING = { a0: -207, a1: -197, b0: -6, b1: 6 };           // paved landing square (quay: water behind it and on its right)
const QUAY_A1 = -198;                                             // the right-hand quay face runs a0..QUAY_A1 at b = b1
const TERR = { a0: -32, a1: -16.5 };                              // lavender terraces (left side)
const HEDGE = { a0: -89, a1: -32 };
// r2: the moon is only a reflection on the pond (top-down camera, no sky). MOON = the reflection centre on the water;
// the mirror sphere for the water shader sits lift·R above it, shifted up the screen by lift·R / tan(pitch).
const MOON = { a: -104, b: 11.5, lift: 0.42, R: 3.6 };
const POND = { a0: -141, a1: -88, b0: 4.5, b1: 34 };            // open water right of the causeway (B: reflection here only)
const CHUNK = 20, TILE_B = 30, PCHUNK = 40, PTILE_B = 44;                                   // static geometry and plants are tiled (a, b)

// Road control points [a, b, halfWidth]. Narrow lanes are wider pockets only where encounters or checkpoints sit.
const CTRL = [
  [-215, 0, 1.9], [-209, 0, 1.9],                                               // dock
  [-206, 0, 5.5], [-199, 0, 5.5],                                               // landing (corridor = paving, areaSD)
  [-192, 1.5, 7.0], [-182, -2.0, 7.5], [-171, 1.5, 7.5], [-160, 3.0, 7.5], [-150, 1.0, 7.5], [-144, 0, 6.0],   // meadow
  [-139, 0, 3.8], [-131, 1.0, 3.6], [-124, 1.5, 4.9], [-120, 1.5, 4.9], [-114, 1.0, 3.6], [-106, 0, 3.6],
  [-102, -0.5, 4.9], [-98, -0.5, 4.9], [-93, -1, 3.6],                          // causeway (two pockets)
  [-88, -1.5, 3.0], [-80, -2, 3.0], [-70, -2, 3.0], [-60, -1.5, 3.0], [-50, -1.5, 3.0], [-40, -2, 3.0], [-34, -2.5, 3.0],   // hedge walk
  [-30, -3.5, 5.0], [-24, -5.5, 5.6], [-19.5, -8.5, 5.0], [-16.5, -10.6, 2.6], [-15, -11, 2.0],   // terraces
  [-11.5, -11, 2.0],                                                            // bridge
  [-8, -11, 3.0], [0, -11, 3.0], [5.0, -11, 1.45], [9, -11, 1.45], [12, -11, 1.2], [15.2, -11, 1.0],   // court, stairs, garden
];
// Trap layout (road a of each trap); each trap's verge is solid for its whole length + 2 u both ends.
const TRAPS = { spikes: -82, ventL: -74, ventR: -71, log: -63, chutes: [-54, -50], combo: -43 };

const catmull = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
const inRect = (a, b, r, m = 0) => a > r.a0 - m && a < r.a1 + m && b > r.b0 - m && b < r.b1 + m;
const rectSD = (a, b, a0, a1, b0, b1) => Math.max(a0 - a, a - a1, b0 - b, b - b1);

// =====================================================================================================================
export function buildLevel2(scene) {
  const rng = rngOf((G.seed ^ 0x12a2) >>> 0), r = (a, b) => a + (b - a) * rng();
  const W = { props: [], obstacles: [], encounters: [], trapSlots: [], checkpoints: [], lights: [], landmarks: [], labels: [], rng, level: 2, record: [] };
  G.world = W;

  // ------------------------------------------------------------------------------------------- road samples
  const raw = [];
  for (let i = 0; i < CTRL.length - 1; i++) {
    const p0 = CTRL[Math.max(0, i - 1)], p1 = CTRL[i], p2 = CTRL[i + 1], p3 = CTRL[Math.min(CTRL.length - 1, i + 2)];
    const n = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 4));
    for (let k = 0; k < n; k++) { const t = k / n; raw.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t), lerp(p1[2], p2[2], smooth(0, 1, t))]); }
  }
  raw.push(CTRL[CTRL.length - 1].slice());
  const cum = [0]; for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = cum[cum.length - 1], STEP = 0.5, N = Math.ceil(total / STEP) + 1;
  const RA = new Float32Array(N), RB = new Float32Array(N), RH = new Float32Array(N), RW = new Float32Array(N), RS = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const s = Math.min(total, i * STEP); while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    RA[i] = lerp(raw[j][0], raw[j + 1][0], f); RB[i] = lerp(raw[j][1], raw[j + 1][1], f); RW[i] = lerp(raw[j][2], raw[j + 1][2], f); RS[i] = s;
  }
  // progress counts from the landing (a = -205): the dock behind it is t = 0
  let s0 = 0; for (let i = 0; i < N; i++) if (RA[i] >= -205) { s0 = RS[i]; break; }
  const sEnd = total;
  W.road = { RA, RB, RH, RW, RS, N, length: sEnd - s0, s0, total };
  const order = Array.from({ length: N }, (_, i) => i).sort((p, q) => RA[p] - RA[q]);
  const OA = Float32Array.from(order.map((i) => RA[i]));
  function nearestAB(a, b, out = {}) {
    let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; if (OA[m] < a) lo = m + 1; else hi = m; }
    let best = 1e9, bi = 0;
    for (let k = lo; k < N; k++) { const da = OA[k] - a; if (da * da > best) break; const i = order[k], db = RB[i] - b, d = da * da + db * db; if (d < best) { best = d; bi = i; } }
    for (let k = lo - 1; k >= 0; k--) { const da = OA[k] - a; if (da * da > best) break; const i = order[k], db = RB[i] - b, d = da * da + db * db; if (d < best) { best = d; bi = i; } }
    let fi = bi, fd = best;
    for (const [i0, i1] of [[bi - 1, bi], [bi, bi + 1]]) {
      if (i0 < 0 || i1 >= N) continue;
      const ea = RA[i1] - RA[i0], eb = RB[i1] - RB[i0], l2 = ea * ea + eb * eb || 1;
      const f = clamp(((a - RA[i0]) * ea + (b - RB[i0]) * eb) / l2, 0, 1), pa = RA[i0] + ea * f, pb = RB[i0] + eb * f, d = (a - pa) ** 2 + (b - pb) ** 2;
      if (d < fd) { fd = d; fi = i0 + f; }
    }
    const i0 = Math.min(N - 2, Math.floor(fi)), ta = RA[i0 + 1] - RA[i0], tb = RB[i0 + 1] - RB[i0];
    const ia = Math.floor(fi), fr = fi - ia, ib = Math.min(N - 1, ia + 1);
    out.i = fi; out.d = Math.sqrt(fd);
    out.side = (ta * (b - lerp(RB[ia], RB[ib], fr)) - tb * (a - lerp(RA[ia], RA[ib], fr))) >= 0 ? 1 : -1;
    out.h = 0; out.hw = lerp(RW[ia], RW[ib], fr); out.s = lerp(RS[ia], RS[ib], fr); out.ra = lerp(RA[ia], RA[ib], fr);
    return out;
  }
  W.nearestAB = nearestAB;
  // side: +1 = right of travel = +b (the road runs toward +a)

  // ------------------------------------------------------------------------------------------- land, water, heights
  /** Land width beyond the corridor edge on one side, by the nearest road point's a (−99: water right at the edge). */
  function verge(ra, side, a, b) {
    const n1 = (vnoise(a * 0.21, side > 0 ? 3 : 5, 701) - 0.5), ra2 = ra + n1 * 3;
    if (ra < -207.25) return -99;                                                // r2: the landing stands on the water's edge
    if (ra < -196) return ra < QUAY_A1 ? 0.1 : 12 + n1 * 3;                     // r3: water on both sides of the quay
    if (ra2 < -141) return 22 + n1 * 8;
    if (ra < -89) return 0.55 + 0.12 * n1;
    if (ra < -32) {
      // r3: the left slope starts narrow at the causeway (no cliff-cut plateau); right of the lane a strip of forest
      // floor (dark pines, shrubs) instead of black void, pond only through the boulder band (with spillways)
      if (side < 0) return lerp(1.2, 21 + n1 * 8 + (vnoise(a * 0.35, b * 0.35, 703) - 0.5) * 6, smooth(-89.5, -81, ra));   // r4: ragged shore
      if (ra > -58 && ra < -46) return TRAPS.chutes.some((c) => Math.abs(ra - c) < 1.3) ? 0.12 : 0.7;
      return lerp(2.6, 7.5 + n1 * 2.5, smooth(-89.5, -85, ra) * smooth(-58, -61.5, ra) + smooth(-46, -42.5, ra) * smooth(-31, -34, ra));
    }
    if (ra < -16.5) return side < 0 ? 19 + n1 * 6 : 1.4 + n1 * 0.7;
    return -99;
  }
  /** Terrace step height (0, 0.55, 1.1, 1.65) by the distance outside the corridor, left of the path. */
  const terraceH = (ra, side, ex) => (side < 0 && ra > TERR.a0 && ra < TERR.a1 && ex > 0.6 ? 0.55 * Math.min(3, Math.floor((ex - 0.6) / 2.4) + 1) : 0);
  function landHeight(a, b, n) {
    const ex = n.d - n.hw, side = n.side, ra = n.ra;
    if (inRect(a, b, COURT, -1.0)) return 0;                                       // courtyard platform (faces drawn)
    if (inRect(a, b, LANDING, 0.05)) return 0;                                     // landing quay (faces drawn)
    const le = ex - verge(ra, side, a, b);
    let h = 0;
    if (ex > 0) {
      if (ra < -141 && ra > -197) h = smooth(1.5, 13, ex) * 0.9 + (fbm(a * 0.1, b * 0.1, 711) - 0.5) * 0.5 * smooth(0.5, 3, ex);
      else if (ra > HEDGE.a0 && ra < HEDGE.a1 && side < 0) {
        h = (smooth(0.6, 9.5, ex) * 3.8 + (fbm(a * 0.15, b * 0.15, 713) - 0.5) * 0.5 * smooth(1, 4, ex)) * smooth(-89.5, -80, ra);
        for (const c of TRAPS.chutes) h -= 0.45 * smooth(1.4, 0.4, Math.abs(ra - c)) * smooth(0.6, 2.5, ex);   // r2: a carved gully per chute
      }
      else if (ra > TERR.a0 && ra < TERR.a1 && side < 0) h = terraceH(ra, side, ex);
      else h = (fbm(a * 0.13, b * 0.13, 717) - 0.5) * 0.3 * smooth(0.5, 3, ex);
    }
    if (le > 0) return lerp(Math.min(h, 0), BED_Y, smooth(0, 1.3, le));
    // r3: a raised slope runs down to its own shoreline (a hill, not a flat plateau cut off by a cliff)
    if (h > 0 && ra > HEDGE.a0 - 1 && ra < HEDGE.a1 && side < 0) h *= smooth(0, 7, -le);
    return h;
  }
  W.landEx = (a, b) => { const n = nearestAB(a, b); if (inRect(a, b, COURT, -1.0)) return -1; return n.d - n.hw - verge(n.ra, n.side, a, b); };

  // lattice heights + colours
  const LNA = LAT.a1 - LAT.a0 + 1, LNB = LAT.b1 - LAT.b0 + 1, LH = new Float32Array(LNA * LNB);
  const nr = {};
  for (let j = 0; j < LNB; j++) for (let i = 0; i < LNA; i++) { const a = LAT.a0 + i, b = LAT.b0 + j; nearestAB(a, b, nr); LH[j * LNA + i] = landHeight(a, b, nr); }
  const latticeH = (a, b) => {
    const fi = clamp(a - LAT.a0, 0, LNA - 1.001), fj = clamp(b - LAT.b0, 0, LNB - 1.001), i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * LNA + i;
    const h00 = LH[k], h10 = LH[k + 1], h01 = LH[k + LNA], h11 = LH[k + LNA + 1];
    return u >= v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h01 - h00) * v + (h11 - h01) * u;
  };
  W.terrainAB = latticeH;

  // 0.5 u query grid: excess (corridor) and progress
  const CELL = 0.5, NA = Math.round((LAT.a1 - LAT.a0) / CELL) + 1, NB = Math.round((LAT.b1 - LAT.b0) / CELL) + 1;
  const EG = new Float32Array(NA * NB), TG = new Float32Array(NA * NB);
  const areaSD = (a, b) => Math.min(
    rectSD(a, b, COURT.a0 + 0.35, COURT.a1 - 0.2, COURT.b0 + 0.45, COURT.b1 - 0.45),
    rectSD(a, b, ST.a0 - 0.6, ST.a1 + 1.2, ST.b0 + 0.35, ST.b1 - 0.35),
    rectSD(a, b, I.a0 - 0.05, I.a1 - 0.3, I.b0 + 0.3, I.b1 - 0.3),
    rectSD(a, b, LANDING.a0, LANDING.a1, LANDING.b0, LANDING.b1));
  for (let j = 0; j < NB; j++) for (let i = 0; i < NA; i++) {
    const a = LAT.a0 + i * CELL, b = LAT.b0 + j * CELL; nearestAB(a, b, nr);
    const k = j * NA + i; EG[k] = Math.min(nr.d - nr.hw, areaSD(a, b)); TG[k] = clamp((nr.s - s0) / (sEnd - s0), 0, 1);
  }
  W.grid = { CELL, NA, NB, EG, TG };
  function sampleGrid(A, a, b) {
    const fi = clamp((a - LAT.a0) / CELL, 0, NA - 1.001), fj = clamp((b - LAT.b0) / CELL, 0, NB - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * NA + i;
    return lerp(lerp(A[k], A[k + 1], u), lerp(A[k + NA], A[k + NA + 1], u), v);
  }
  W.excessAB = (a, b) => (a < LAT.a0 || a > LAT.a1 || b < LAT.b0 || b > LAT.b1 ? 99 : sampleGrid(EG, a, b));
  W.excess = (x, z) => W.excessAB(-(x + z) * SQ, (x - z) * SQ);
  W.corridorContains = (x, z) => W.excess(x, z) <= 0.001;
  W.roadT = (x, z) => sampleGrid(TG, -(x + z) * SQ, (x - z) * SQ);

  // walkable height: decks, stairs, island and courtyard first, then the lattice
  W.bridge = null;                                                                  // (level-1 stream bridge: none)
  W.heightAB = (a, b) => {
    if (a >= I.a0 - 0.02 && a <= I.a1 && b >= I.b0 && b <= I.b1) return I.top;
    if (b >= ST.b0 && b <= ST.b1 && a >= ST.a0 && a < I.a0) return I.top * clamp((a - ST.a0) / (ST.a1 - ST.a0), 0, 1);
    if (inRect(a, b, COURT)) return 0;
    if (a > DOCK.a0 && a < DOCK.a1 && Math.abs(b) < DOCK.hb + 0.2) return Math.max(DOCK.y, latticeH(a, b));
    if (a > BRIDGE.a0 && a < BRIDGE.a1 && Math.abs(b - BRIDGE.b) < BRIDGE.hb + 0.2) return Math.max(BRIDGE.y, latticeH(a, b));
    return latticeH(a, b);
  };
  W.heightAt = (x, z) => W.heightAB(-(x + z) * SQ, (x - z) * SQ);
  W.roadAt = (s, out = {}) => {
    const f = clamp(s / STEP, 0, N - 1.001), i = Math.floor(f), u = f - i;
    out.a = lerp(RA[i], RA[i + 1], u); out.b = lerp(RB[i], RB[i + 1], u); out.hw = lerp(RW[i], RW[i + 1], u);
    const [x, z] = toW(out.a, out.b); out.x = x; out.z = z; out.s = s; out.t = clamp((s - s0) / (sEnd - s0), 0, 1);
    const [x1, z1] = toW(RA[i + 1], RB[i + 1]), [x0, z0] = toW(RA[i], RB[i]), l = Math.hypot(x1 - x0, z1 - z0) || 1;
    out.tx = (x1 - x0) / l; out.tz = (z1 - z0) / l; out.y = W.heightAt(x, z);
    return out;
  };
  W.roadAtT = (t, out) => W.roadAt(s0 + clamp(t, 0, 1) * (sEnd - s0), out);
  W.sAtA = (a) => { for (let i = 0; i < N; i++) if (RA[i] >= a) return RS[i]; return sEnd; };
  W.atS = (s, lat = 0) => {
    const p = W.roadAt(s), nx = -p.tz, nz = p.tx, [, rb] = toAB(p.x + nx, p.z + nz), sgn = (rb - p.b) >= 0 ? 1 : -1;
    const x = p.x + nx * lat * sgn, z = p.z + nz * lat * sgn; return { x, z, y: W.heightAt(x, z), s: p.s, tx: p.tx, tz: p.tz, hw: p.hw };
  };
  W.at = (a, lat = 0) => W.atS(W.sAtA(a), lat);
  /** Road-space point (a, b) of the road at a, offset sideways by lat (+ = right). */
  const abAt = (a, lat) => { const q = W.at(a, lat); return toAB(q.x, q.z); };
  const hwAt = (a) => W.roadAt(W.sAtA(a)).hw;
  const pathHalf = (ra, hw) => (ra < -207 ? hw : ra < -196 ? 2.2 : ra < -141 ? 1.55 : ra < -89 ? hw - 0.25 : ra < -32 ? hw : ra < -16.5 ? 1.9 : ra < 5.2 ? 2.0 : 1.0);
  W.pathHalfAt = (a, b) => { const n = nearestAB(a, b); return pathHalf(n.ra, n.hw); };
  /** On the walked path surface (plants must stay off it). */
  W.onPath = (a, b, m = 0) => { if (inRect(a, b, COURT)) return true; const n = nearestAB(a, b); return n.d < pathHalf(n.ra, n.hw) + m; };
  attachObstacles(W);

  // ------------------------------------------------------------------------------------------- build helpers
  const nCh = Math.ceil((LAT.a1 - LAT.a0) / CHUNK), soups = Array.from({ length: nCh }, () => new Soup());
  const chunkOf = (a) => soups[clamp(Math.floor((a - LAT.a0) / CHUNK), 0, nCh - 1)];
  const SA = (a) => chunkOf(a);
  const group = new THREE.Group(); group.name = 'level2';
  const groundY = (a, b) => W.heightAB(a, b);
  // plants: recorded for the checks (support = 'ground' | 'water' | number)
  const P = (kind, a, b, y, s, c = null, ry = rng() * TAU) => { const [x, z] = toW(a, b); plant(kind, x, y, z, ry, s, c); };
  /** Water plant: on the water surface where the bed is below it, else on the bank. */
  const PW = (kind, a, b, s) => { const g = latticeH(a, b); P(kind, a, b, g < WATER - 0.02 ? WATER : g, s); };
  const putOb = (o) => W.addObstacle(o);
  const PROP = {
    crate: { type: 'box', hx: 0.6, hz: 0.6, h: 1.25 }, crate2: { type: 'box', hx: 0.8, hz: 0.65, h: 2.0 }, rockC: { type: 'circle', r: 0.9, h: 1.5 },
    block: { type: 'box', hx: 1.0, hz: 0.45, h: 1.15 }, lamp: { type: 'circle', r: 0.24, h: 2.4 }, shrine: { type: 'box', hx: 0.75, hz: 0.6, h: 2.1 },
    pillar: { type: 'circle', r: 0.62, h: 3.0 }, barrel: { type: 'circle', r: 0.45, h: 1.1 }, post: { type: 'circle', r: 0.16, h: 1.2 },
    // r2 checkpoint markers (no more repeated doll-size huts): stone lantern (2.9 u, 1.65× the hero), well, stacked crates
    lantern: { type: 'circle', r: 0.62, h: 2.9 }, well: { type: 'circle', r: 1.0, h: 1.0 }, crateStack: { type: 'box', hx: 1.1, hz: 0.62, h: 2.2 },
    bollard: { type: 'circle', r: 0.2, h: 0.7 },
  };
  /** Place a prop at road (a, b) (drawn by drawProp into its chunk; blocking ones become obstacles). */
  function put(type, a, b, o = {}) {
    const [x, z] = toW(a, b), y = o.y !== undefined ? o.y : groundY(a, b);
    const p = Object.assign({ type, x, z, y, a, b, rot: o.rot !== undefined ? o.rot : rng() * TAU, s: 1, seed: Math.floor(rng() * 1e6) }, o); p.y = y;
    W.props.push(p);
    const sh = o.shape !== undefined ? o.shape : PROP[type];
    if (sh) {
      const ob = sh.type === 'circle' ? { type: 'circle', x, z, r: sh.r * p.s } : { type: 'box', x, z, hx: sh.hx * p.s, hz: sh.hz * p.s, rot: p.rot };
      ob.y0 = y - 0.5; ob.y1 = y + sh.h * p.s; ob.kind = type; ob.proj = sh.proj !== false; p.obstacle = putOb(ob);
    }
    drawProp(SA(a), p);
    return p;
  }
  W.put = (type, x, z, o) => { const [a, b] = toAB(x, z); return put(type, a, b, o); };

  // ------------------------------------------------------------------------------------------- terrain mesh
  for (let ci = 0; ci < nCh; ci++) {
    const S = soups[ci], ia0 = ci * CHUNK, ia1 = Math.min(LNA - 1, ia0 + CHUNK);
    const V = new Map(), vert = (i, j) => {
      const key = j * LNA + i; let v = V.get(key); if (v) return v;
      const a = LAT.a0 + i, b = LAT.b0 + j, h = LH[key], [x, z] = toW(a, b);
      v = [x, h, z, groundCol(a, b, h)]; V.set(key, v); return v;
    };
    for (let j = 0; j < LNB - 1; j++) for (let i = ia0; i < ia1; i++) {
      const k = j * LNA + i, hs = [LH[k], LH[k + 1], LH[k + LNA], LH[k + LNA + 1]];
      if (Math.max(...hs) < BED_Y + 0.05 && (i + j) % 3) continue;                    // deep water bed: sparse (unseen)
      const p00 = vert(i, j), p10 = vert(i + 1, j), p01 = vert(i, j + 1), p11 = vert(i + 1, j + 1);
      const steep = Math.max(...hs) - Math.min(...hs) > 0.9, a = LAT.a0 + i + 0.5, b = LAT.b0 + j + 0.5;
      const layer = steep ? L.rock : hs.every((h) => h < -0.3) ? L.dirt : (fbm(a * 0.3, b * 0.3, 721) > 0.62 ? L.dirt : L2L.moss);
      S.tri(p00, p01, p11, null, layer, 0.95); S.tri(p00, p11, p10, null, layer, 0.95);
    }
  }
  function groundCol(a, b, h) {
    if (h < -0.3) return mixC(P2.earth, P2.earthD, smooth(-0.4, -1.6, h));       // bank and bed (under the dark water)
    const n = nearestAB(a, b), ex = n.d - n.hw, ph = pathHalf(n.ra, n.hw);
    const rim = smooth(ph + 1.0, ph + 0.15, n.d) * 0.65 + (n.ra > HEDGE.a0 && n.ra < HEDGE.a1 ? smooth(1.6, 0.2, Math.abs(ex)) * 0.5 : 0);
    let c = mossColAt(a, b, smooth(0.5, 4, ex) * 0.3, rim);
    if (n.ra > HEDGE.a0 && n.ra < HEDGE.a1 && n.side < 0 && ex > 0.8) c = mixC(c, mixC(P2.rockWD, P2.rockW, fbm(a * 0.4, b * 0.4, 723)), smooth(1, 4, ex) * 0.3 * smooth(-88, -80, n.ra));   // rocky slope (r3: mostly forest floor)
    if (h > 0.3) c = mulC(c, 1 + 0.06 * h);
    return c;
  }

  // ------------------------------------------------------------------------------------------- path ribbon
  {
    let prev = null;
    for (let i = 0; i < N; i += 2) {
      const a = RA[i]; const p = W.roadAt(RS[i]), nx = -p.tz, nz = p.tx;
      const deck = (a > DOCK.a0 - 0.2 && a < DOCK.a1) || (a > BRIDGE.a0 - 0.2 && a < BRIDGE.a1 + 0.2) || a > COURT.a0 - 0.2;
      if (deck || inRect(a, RB[i], LANDING, 0.3)) { prev = null; continue; }
      const ph = pathHalf(a, RW[i]), OFF = [-1, -0.62, -0.3, 0, 0.3, 0.62, 1].map((k, j) => k * ph + (j === 0 || j === 6 ? (vnoise(a * 0.55, j, 733) - 0.5) * 0.5 : 0));   // r3: ragged edges
      const flag = a > -141 && a < -16.5;                                           // causeway, hedge walk, terraces: stone
      const row = OFF.map((o, k) => {
        const x = p.x + nx * o, z = p.z + nz * o, f = fbm(a * 0.3, o * 0.4 + 3, 731), edge = k === 0 || k === 6;
        let c = flag ? mixC(P2.flag, P2.flagD, 0.25 + f * 0.6) : mixC(P2.rim, mixC(P2.earth, P2.rim, 0.5), f);
        if (edge) c = mixC(c, P2.mossD, 0.45);
        if (flag && a > -89 && a < -32) c = mulC(c, 0.86);                         // the lane: darker, worn
        // r3: wear: broad darker/lighter patches (traffic down the middle, damp toward the edges), moss creeping in
        c = mulC(c, 0.84 + 0.3 * fbm(a * 0.09, o * 0.25 + 9, 735)); if (Math.abs(o) > ph * 0.55 && fbm(a * 0.35, o + 2, 737) > 0.58) c = mixC(c, P2.mossD, 0.4);
        return [x, W.heightAt(x, z) + (edge ? 0.02 : 0.045), z, c];
      });
      if (prev) {
        const S = SA(a);
        for (let k = 0; k < 6; k++) { const A = prev[k], B = prev[k + 1], Cc = row[k + 1], D = row[k]; S.tri(A, B, D, null, flag ? L2L.flag : L.dirt, 0.9); S.tri(B, Cc, D, null, flag ? L2L.flag : L.dirt, 0.9); }
      }
      prev = row;
    }
    // meadow stepping stones along the path (pale, flat)
    for (let a = -195; a < -142; a += 1.15 + rng() * 0.4) {
      const [sa, sb] = abAt(a, (rng() - 0.5) * 1.3), [x, z] = toW(sa, sb), rr = 0.3 + rng() * 0.14, rot = rng() * TAU, S = SA(sa);
      S.cyl(rr * 1.08, 0.06, x, 0.03, z, mulC(P2.stoneD, 0.7), { n: 7, l: L.rock, r: [0, rot, 0], rz: rr * 0.85 });
      S.cyl(rr, 0.07, x, 0.09, z, mixC(P2.stone, P2.stoneD, rng() * 0.35), { n: 7, l: L.rock, rough: 0.8, r: [0, rot, 0], rz: rr * 0.8, rt: 0.85 });
    }
  }

  // r3: puddles (dark, glossy) and loose stones along the long stretches of path (meadow, causeway, terraces)
  for (let a = -193; a < -18; a += 5.5 + rng() * 4) {
    if (a > HEDGE.a0 - 1 && a < HEDGE.a1 + 1) continue;                                   // trap lane stays readable
    const hw = hwAt(a), ph = pathHalf(a, hw), lat = (rng() < 0.5 ? -1 : 1) * ph * (0.35 + 0.45 * rng()), [pa, pb] = abAt(a, lat), [x, z] = toW(pa, pb), S = SA(pa);
    if (inRect(pa, pb, LANDING, 0.5) || inRect(pa, pb, COURT, 0.5)) continue;
    const rr = 0.35 + 0.35 * rng(), rot = rng() * TAU;
    puddle(S, x, W.heightAB(pa, pb) + 0.05, z, rr, rr * (0.5 + 0.3 * rng()), rot);                 // r4: B's puddle (not a black hole)
    for (let j = 0; j < 3; j++) { const [qa, qb] = abAt(a + (rng() - 0.5) * 3, (rng() < 0.5 ? -1 : 1) * (ph - 0.1 - rng() * 0.35)), [qx, qz] = toW(qa, qb); S.rock(0.07 + rng() * 0.08, qx, W.heightAB(qa, qb) + 0.06, qz, mixC(P2.stoneD, P2.stone, rng()), { d: 0, sq: 0.6, jit: 0.05 }); }
  }

  // ------------------------------------------------------------------------------------------- water + moon
  {
    const dummyS = new Soup(), noPlant = () => {};
    const res = buildWater(group, dummyS, W, noPlant) || {};
    const y = WATER, c = [toW(LAT.a0, LAT.b0), toW(LAT.a1 + 10, LAT.b0), toW(LAT.a1 + 10, LAT.b1), toW(LAT.a0, LAT.b1)];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([c[0][0], y, c[0][1], c[2][0], y, c[2][1], c[1][0], y, c[1][1], c[0][0], y, c[0][1], c[3][0], y, c[3][1], c[2][0], y, c[2][1]]), 3));
    if (res.water) { res.water.geometry.dispose(); res.water.geometry = g; }
    // r2: W.moon = the reflection centre on the water (moonInView = the reflection is in view); W.moonSphere = the mirror
    // sphere the water shader reflects (sits lift·R above the water, lift·R / tan(pitch) further up the screen, so its
    // mirror image lands on W.moon); W.pond = the open water it lies in (B draws the reflection there, no disc).
    const [rx, rz] = toW(MOON.a, MOON.b), lift = MOON.lift * MOON.R, [mx, mz] = toW(MOON.a + lift / Math.tan(38 * Math.PI / 180), MOON.b), my = WATER + lift;
    W.moon = { x: rx, y: WATER, z: rz, R: MOON.R, a: MOON.a, b: MOON.b, reflection: true };
    W.moonSphere = { x: mx, y: my, z: mz, R: MOON.R };
    W.pond = { ...POND, y: WATER, corners: [toW(POND.a0, POND.b0), toW(POND.a1, POND.b0), toW(POND.a1, POND.b1), toW(POND.a0, POND.b1)] };
    W.moonCentre = () => [mx, my, mz];
    group.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uMoon) u.uMoon.value.set(mx, my, mz, MOON.R); });
  }

  // ------------------------------------------------------------------------------------------- landing (start)
  {
    // dock deck over the water, posts, a moored ferry with its lantern
    const S = SA(-210);
    for (let a = DOCK.a0; a < DOCK.a1; a += 0.5) {
      const [x, z] = toW(a + 0.25, 0); S.box(DOCK.hb * 2 + 0.2, 0.12, 0.46, x, DOCK.y - 0.06, z, mixC(P2.wood, P2.woodD, rng() * 0.6), { l: L2L.plank, r: [0, Math.PI / 4, 0], jit: 0.05 });
    }
    for (let a = DOCK.a0 + 0.3; a < DOCK.a1; a += 2.2) for (const b of [-DOCK.hb - 0.05, DOCK.hb + 0.05]) {
      const [x, z] = toW(a, b); S.cyl(0.13, 2.0, x, -0.65, z, P2.woodD, { n: 6, l: L.wood }); put('post', a, b, { y: DOCK.y, draw: 'none' });
    }
    // r2: the landing is a quay on the water's edge: stone faces behind it and along its right side down to the bed,
    // the jetty (dock) out the back, mooring posts, a ferry at the jetty and a small rowing boat tied up at the quay
    boat(S, -212.3, 3.75, 5.0, 2.1, 0.02, true);
    boat(S, -202.6, 7.45, 3.5, 1.35, -0.06, false);
    { const [x0, z0] = toW(-201.2, 5.75), [xm, zm] = toW(-201.0, 6.55), [x1, z1] = toW(-200.95, 7.25);        // bow line to a bollard
      S.seg([x0, 0.62, z0], [xm, WATER + 0.32, zm], 0.03, 0.03, P2.reedH, { n: 4, l: L.wood }); S.seg([xm, WATER + 0.32, zm], [x1, WATER + 0.42, z1], 0.03, 0.03, P2.reedH, { n: 4, l: L.wood }); }
    quayFace([[LANDING.a0, LANDING.b1], [QUAY_A1, LANDING.b1]]); quayFace([[LANDING.a0, LANDING.b0], [QUAY_A1, LANDING.b0]]);
    quayFace([[LANDING.a0, LANDING.b0], [LANDING.a0, -DOCK.hb - 0.1]]); quayFace([[LANDING.a0, DOCK.hb + 0.1], [LANDING.a0, LANDING.b1]]);
    for (const a of [-206.3, -203.9, -201.2, -198.7]) put('bollard', a, LANDING.b1 - 0.32, { rot: Math.PI / 4 });
    for (const b of [-4.6, 4.6]) put('bollard', LANDING.a0 + 0.32, b, { rot: Math.PI / 4 });
    for (const a of [-205.0, -200.6]) put('bollard', a, LANDING.b0 + 0.32, { rot: Math.PI / 4 });
    for (let k = 0; k < 7; k++) {                                                    // reeds in the inlet, clear of the boat
      const a = -205.5 + k * 1.2 + rng() * 0.5, b = 9.4 + rng() * 2.6; if (Math.abs(a + 202.6) < 2.4 && b < 9.2) continue;
      for (let j = 0; j < 3; j++) PW(rng() < 0.45 ? 'reed' : 'tallgrass', a + (rng() - 0.5) * 0.7, b + (rng() - 0.5) * 0.7, 0.85 + 0.35 * rng());
    }
    // paved landing square
    paving(LANDING.a0, LANDING.a1, LANDING.b0, LANDING.b1, 0.9, () => mixC(P2.flag, P2.flagD, rng() * 0.8));
    for (const [a, b] of [[-206.1, -5.2], [-206.1, 5.2], [-197.9, -5.2], [-197.9, 5.2]]) lampPost(a, b, 'landing');
    for (const [t, a, b] of [['crate2', -199.4, -5.0], ['crate', -201.8, -5.2], ['barrel', -202.85, -5.35], ['barrel', -197.2, 6.7], ['crate', -196.4, -6.9]]) put(t, a, b, { rot: Math.PI / 4 + (rng() - 0.5) * 0.4 });
  }

  // ------------------------------------------------------------------------------------------- checkpoints and goal
  {
    // r2: four different markers instead of one small hut repeated (stone lantern, well, stacked crates, squat lantern);
    // light: the marker's own lamp (kind 'shrine' for game/fx), ly = its height above the ground
    const CP = [[-203, -4.3, 'lantern', 1.87, 0, 1], [-142.5, 4.4, 'well', 1.6, 0, 1], [-31.5, -4.0, 'crateStack', 2.38 * 1.3, 0, 1.3], [-17.8, 3.0, 'lantern', 1.87, 1, 1]];
    CP.forEach(([a, lat, kind, ly, v, sc], i) => {
      const q = W.at(a, lat), [qa, qb] = toAB(q.x, q.z);
      const sh = put(kind, qa, qb, { rot: Math.atan2(-q.tz, -q.tx), lit: i === 0, v, s: sc, checkpoint: i });
      const sp = W.at(a, 0);
      W.checkpoints.push({ i, x: q.x, z: q.z, y: q.y, spawnX: sp.x, spawnZ: sp.z, lit: i === 0, prop: sh, s: sp.s, marker: kind });
      W.lights.push({ x: q.x, y: q.y + ly, z: q.z, color: 0xffc070, intensity: i === 0 ? 6 : 0, range: 7, flicker: 1, kind: 'shrine', cp: i });
    });
    const g = W.at(14.6, 0);
    W.goal = { x: g.x, z: g.z, y: g.y, s: g.s, t: W.roadT(g.x, g.z), halfWidth: 1.3, tx: g.tx, tz: g.tz, door: true };
    const [ax, az] = toW(ARENA.a, ARENA.b);
    W.arena = { x: ax, z: az, y: 0, r: ARENA.r };
  }

  // ------------------------------------------------------------------------------------------- meadow
  const CLEAR = [{ a: -181, b: -2.5, r: 5.2 }, { a: -160.5, b: 3.0, r: 5.4 }];
  {
    // plume bands: arcs round each clearing (open where the road enters and leaves), an outer echo band, and bands
    // curving along the corridor edges between the clearings
    const bands = [];
    for (const c of CLEAR) {
      bands.push({ c, r: c.r + 1.2, t0: 112, t1: 246, w: 1.6 }, { c, r: c.r + 1.4, t0: -66, t1: 68, w: 1.7 });
      bands.push({ c, r: c.r + 4.2, t0: 128, t1: 214, w: 1.0 }, { c, r: c.r + 4.4, t0: -40, t1: 34, w: 1.0 });
    }
    const plumeAt = (a, b, sc) => {
      if (W.onPath(a, b, 0.45) || W.landEx(a, b) > -0.3) return;
      const [x, z] = toW(a, b); plant(rng() < 0.3 ? 'plume1' : 'plume', x, groundY(a, b), z, rng() * TAU, [sc * (0.9 + 0.2 * rng()), sc, sc * (0.9 + 0.2 * rng())]);
    };
    for (const B of bands) {
      const len = B.r * (B.t1 - B.t0) * Math.PI / 180, n = Math.round(len / (B.w < 1.2 ? 0.62 : 0.38));   // echo bands sparser
      for (let k = 0; k < n; k++) {
        const u = (k + rng() * 0.6) / n, deg = B.t0 + (B.t1 - B.t0) * u, ends = smooth(0, 0.12, u) * smooth(1, 0.88, u), hk = 0.8 + 0.45 * vnoise(u * 6 + B.r, 1, 741);
        for (let row = 0; row < (k % 4 === 0 ? 2 : 1); row++) {
          const rr = B.r + (rng() - 0.5) * B.w * 1.1, t = deg * Math.PI / 180, ca = B.c.a + rr * Math.sin(t), cb = B.c.b + rr * Math.cos(t);
          const m = 2 + Math.floor(rng() * 3);
          for (let j = 0; j < m; j++) plumeAt(ca + (rng() - 0.5) * 0.55, cb + (rng() - 0.5) * 0.55, hk * (0.7 + 0.3 * ends) * (0.88 + 0.24 * rng()));
        }
      }
    }
    for (const side of [-1, 1]) for (let a = -192; a < -146; a += 0.55) {         // edge bands, wobbling in and out
      if (CLEAR.some((c) => Math.abs(a - c.a) < c.r + 2.5)) continue;
      const lat = side * (hwAt(a) - 0.6 - 1.4 * (0.5 + 0.5 * Math.sin(a * 0.31 + side))), [ca, cb] = abAt(a, lat);
      for (let j = 0; j < 2; j++) plumeAt(ca + (rng() - 0.5) * 0.6, cb + (rng() - 0.5) * 0.9, 0.85 + 0.3 * rng());
    }
    // golden grass patches, nested inside the bands
    for (const [ga, gb, gr] of [[-186.5, 5.2, 2.0], [-170, -5.4, 2.3], [-154, -4.0, 1.9], [-165, 8.2, 1.8]]) {
      for (let a = ga - gr; a <= ga + gr; a += 0.4) for (let b = gb - gr; b <= gb + gr; b += 0.4) {
        const ja = a + (rng() - 0.5) * 0.3, jb = b + (rng() - 0.5) * 0.3, d = Math.hypot(ja - ga, jb - gb) / gr;
        if (d > 1 - 0.25 * vnoise(ja * 1.3, jb * 1.3, 743) || W.onPath(ja, jb, 0.4)) continue;
        P('gold', ja, jb, groundY(ja, jb), (0.85 + 0.35 * (1 - d)) * (0.85 + 0.3 * rng()));
      }
    }
    // speck flowers on the dark rims just outside the bands
    const SPK = [P2.pink, P2.purple, P2.orange, P2.yellow, P2.pink];
    for (const c of CLEAR) for (let k = 0; k < 140; k++) {
      const t = rng() * TAU, rr = c.r + 2.6 + rng() * 1.2, a = c.a + rr * Math.sin(t), b = c.b + rr * Math.cos(t);
      if (W.onPath(a, b, 0.3) || W.landEx(a, b) > -0.3) continue;
      P('speck', a, b, groundY(a, b), 0.8 + 0.5 * rng(), mulC(SPK[k % SPK.length], 0.9 + 0.2 * rng()));
    }
    // a wooden fence along the outer meadow, cone pines and shrubs beyond it, a big layered tree by the second clearing
    for (const side of [-1, 1]) {
      let prevP = null;
      for (let a = -194; a < -143; a += 2.1) {
        if (side > 0 && a > -176 && a < -171) { prevP = null; continue; }           // a gap toward the far shrubs
        const [pa, pb] = abAt(a, side * (hwAt(a) + 2.6 + 0.4 * Math.sin(a * 0.2)));
        put('post', pa, pb, { rot: Math.PI / 4, draw: 'fence', shape: null });
        if (prevP) { const S = SA(pa), [x0, z0] = toW(prevP[0], prevP[1]), [x1, z1] = toW(pa, pb), y0 = groundY(prevP[0], prevP[1]), y1 = groundY(pa, pb);
          for (const hy of [0.38, 0.78]) S.seg([x0, y0 + hy, z0], [x1, y1 + hy, z1], 0.05, 0.05, mixC(P2.wood, P2.woodD, 0.4), { n: 4, l: L.wood }); }
        prevP = [pa, pb];
      }
      for (let a = -194; a < -142; a += 3.2 + rng() * 2) {
        const lat = side * (hwAt(a) + 5 + rng() * 9), [pa, pb] = abAt(a, lat), y = groundY(pa, pb);
        if (W.landEx(pa, pb) > -1) continue;
        if (rng() < 0.62) { const t = conePine(SA(pa), pa, pb, 900 + Math.floor(rng() * 1e4), 4.4 + rng() * 2.4, y); W.record.push({ what: 'pine', x: t.x, z: t.z, y, support: 'ground' }); }
        else { shrub(SA(pa), pa, pb, 0.7 + rng() * 0.5, 950 + Math.floor(rng() * 1e4), y); }
      }
    }
    { const [ta, tb] = abAt(-156, 12.5); const t = bigTree(SA(ta), ta, tb, 977, 1.1, groundY(ta, tb)); putOb({ type: 'circle', x: t.x, z: t.z, r: t.r, y0: -1, y1: 6, kind: 'tree' }); }
    // a chest with its lamp in the first clearing, off the path
    { const [ca, cb] = abAt(-179, -4.6); chest(SA(ca), ca, cb, groundY(ca, cb), 0.3, W); lampPost(ca - 0.9, cb - 0.9, 'meadow', 0.75); }
  }

  // ------------------------------------------------------------------------------------------- causeway and pond
  {
    // kerb stones along both edges, reeds and tall grass in the water on both sides, mooring poles far out
    for (const side of [-1, 1]) for (let a = -140; a < -89; a += 0.55) {
      const hw = hwAt(a), [ka, kb] = abAt(a, side * (hw + 0.18)), [x, z] = toW(ka, kb), S = SA(ka);
      // r3: ragged kerb: stones of varying size, some sunk or tilted, a few missing (moss in the gap)
      if (rng() < 0.13) { if (rng() < 0.5) P('clover', ka, kb, groundY(ka, kb), 0.7 + 0.3 * rng()); }
      else { const sz = 0.75 + 0.5 * rng(), sunk = rng() < 0.2 ? -0.08 : 0; S.box(0.5 * sz, 0.22, 0.34 * (0.85 + 0.3 * rng()), x, 0.02 + sunk, z, mixC(P2.stone, P2.stoneD, 0.3 + 0.5 * rng()), { l: L.rock, r: [(rng() - 0.5) * 0.25, Math.PI / 4 + (rng() - 0.5) * 0.45, (rng() - 0.5) * 0.2], jit: 0.07 }); }
      if (rng() < 0.55) {
        const m = 2 + Math.floor(rng() * 3), [ra, rb] = abAt(a, side * (hw + 0.9 + rng() * 2.2));
        for (let j = 0; j < m; j++) PW(rng() < 0.45 ? 'reed' : 'tallgrass', ra + (rng() - 0.5) * 0.7, rb + (rng() - 0.5) * 0.7, 0.85 + 0.4 * rng());
      }
    }
    for (let k = 0; k < 14; k++) {
      const [pa, pb] = abAt(-136 + k * 3.6 + rng(), (k % 2 ? 1 : -1) * (9 + rng() * 9)), [x, z] = toW(pa, pb), h = 2.4 + rng() * 2;
      if (Math.hypot(pa - MOON.a, pb - MOON.b) < MOON.R + 4.5) continue;                 // r2: no pole through the reflection
      SA(pa).box(0.09, h, 0.09, x, WATER + h / 2 - 0.3, z, mixC(P2.pole, P2.earthD, rng() * 0.5), { l: L.wood, r: [(rng() - 0.5) * 0.1, 0, (rng() - 0.5) * 0.1], jit: 0.05 });
    }
    // water along both edges blocks walking (not shots), as at level 1's stream
    addEdgeWater(-140, -89.5, -1); addEdgeWater(-140, -89.5, 1);
    // lamps on the two pockets (encounters)
    for (const a of [-122, -100]) lampPost(...abAt(a, 4.4), 'causeway', 1);
  }

  // ------------------------------------------------------------------------------------------- hedge walk (traps)
  {
    const lane = (a0, a1, lat, step = 1) => { const pts = []; let a = a0; for (; a <= a1 + 1e-6; a += step) pts.push(abAt(a, lat(a))); if (a - step < a1 - 1e-3) pts.push(abAt(a1, lat(a1))); return pts; };
    const L_ = (k) => (a) => -(hwAt(a) + k), R_ = (k) => (a) => hwAt(a) + k;
    const yG = (a, b) => groundY(a, b);
    // r4: hedges in pieces of ~3 u with varied height, leafy lumps rising behind them (not one long trimmed box)
    const hedgeV = (S, pts, o) => {
      for (let i = 0; i < pts.length - 1; i += 3) {
        const piece = pts.slice(i, Math.min(pts.length, i + 4)); if (piece.length < 2) break;
        hedge(S, piece, { ...o, h: o.h * (0.85 + 0.35 * rng()), seed: o.seed * 7 + i });
        if (rng() < 0.3 && piece[0][0] < -62) { const [pa, pb] = piece[Math.floor(piece.length / 2)], n = nearestAB(pa, pb), [qa, qb] = abAt(n.ra, n.side * (hwAt(n.ra) + 0.95 + 0.25 * rng())); shrub(S, qa, qb, 0.55 + 0.3 * rng(), 1700 + Math.floor(rng() * 1e4), yG(qa, qb)); }
      }
    };
    // r2: every trap stretch is closed on both sides right up to the lane (vergeGaps = 0): hedges, stone walls at the
    // vents (a jet comes out of masonry, never out of a hedge), and through the boulder band stone walls on both sides
    // with a low lip at each chute that only the boulders roll over (lip obstacles block walking; boulders only stop
    // on obstacles whose kind says wall). The chutes come down a real slope (carved gully, walled sides, a heap of
    // waiting boulders at the top) and run out over the right-hand lip into the pond.
    const C0 = TRAPS.chutes[0], C1 = TRAPS.chutes[1], LIP = 1.25;
    // B's rockWall with its moss option (r3, replaces the r2 vertex recolour): k = how bare (1 = bare stone caps)
    const stoneWall = (S, pts, o, k = 0.85) => rockWall(S, pts, { ...o, moss: k >= 0.85 ? 0 : 1 - k });
    const ventWall = (a0, a1, f, seed) => stoneWall(SA((a0 + a1) / 2), lane(a0, a1, f(0.5)), { w: 1.05, h: 1.75, y0: yG, seed, W });
    const bandWall = (side, seed) => {
      const f = side < 0 ? L_(0.45) : R_(0.45), ends = side < 0 ? [-58.5, -45.5] : [-58.5, -39.5];
      stoneWall(SA(-55), lane(ends[0], C0 - LIP, f, 0.5), { w: 0.95, h: 1.45, y0: yG, seed, W });
      stoneWall(SA(-52), lane(C0 + LIP, C1 - LIP, f, 0.5), { w: 0.95, h: 1.45, y0: yG, seed: seed + 1, W });
      stoneWall(SA(-45), lane(C1 + LIP, ends[1], f, 0.5), { w: 0.95, h: side > 0 ? 1.75 : 1.45, y0: yG, seed: seed + 2, W });   // right: holds the combo vent
      for (const c of TRAPS.chutes) {                                                // the lip: low stones, walking blocked, boulders pass
        const pts = lane(c - LIP - 0.05, c + LIP + 0.05, f, 0.5);
        for (const ob of stoneWall(SA(c), pts, { w: 0.95, h: 0.42, y0: yG, seed: seed + 7 + c }, 1)) putOb({ ...ob, y1: ob.y0 + 1 + 0.95, kind: 'lip', proj: false });
        if (side > 0) {
          // r3: the pond-side spillway: two cut-stone cheeks, a worn pale sill, water right below it (verge 0.12 at the
          // chute, so the hero meets a lip over a drop, never a walkable gap), foam where the boulders splash in
          const S = SA(c);
          for (const sd of [-1, 1]) {
            const [pa, pb] = abAt(c + sd * (LIP + 0.12), hwAt(c) + 0.5), [x, z] = toW(pa, pb), gy = yG(pa, pb);
            S.box(0.95, 1.95, 0.5, x, gy + 0.97, z, mixC(P2.block, P2.blockL, 0.35), { l: L2L.dstone, r: [0, Math.PI / 4, 0], jit: 0.03 });
            S.box(1.05, 0.12, 0.6, x, gy + 2.0, z, P2.cope, { l: L.mason, r: [0, Math.PI / 4, 0], jit: 0.02 });
            putOb({ type: 'circle', x, z, r: 0.42, y0: gy - 1, y1: gy + 2.1, kind: 'spillCheek', proj: true });
          }
          for (let k = -2; k <= 2; k++) { const [pa, pb] = abAt(c + k * 0.48, hwAt(c) + 0.5), [x, z] = toW(pa, pb); S.box(0.9, 0.08, 0.46, x, yG(pa, pb) + 0.33, z, mixC(P2.cope, P2.flag, 0.3 + 0.3 * rng()), { l: L2L.flag, r: [0, Math.PI / 4, 0], jit: 0.03 }); }
          const [fa, fb] = abAt(c, hwAt(c) + 2.4), [fx, fz] = toW(fa, fb);
          // r4: no static foam ring (read as a floating exit marker); the splash is an effect at W.splashes
          (W.splashes = W.splashes || []).push({ x: fx, y: WATER, z: fz, chute: TRAPS.chutes.indexOf(c) });
        }
      }
    };
    // left verge
    hedgeV(SA(-84), lane(-89, -77.5, L_(0.45)), { w: 0.9, h: 1.35, y0: yG, seed: 861, W });
    ventWall(-77.5, -70.5, L_, 862);
    hedgeV(SA(-64), lane(-70.5, -58.5, L_(0.45)), { w: 0.9, h: 1.4, y0: yG, seed: 863, W });
    bandWall(-1, 864);
    hedgeV(SA(-40), lane(-45.5, -30.5, L_(0.45)), { w: 0.9, h: 1.35, y0: yG, seed: 865, W });
    // right verge
    hedgeV(SA(-84), lane(-89, -74.5, R_(0.45)), { w: 0.9, h: 1.3, y0: yG, seed: 871, W });
    ventWall(-74.5, -67.5, R_, 872);
    hedgeV(SA(-62), lane(-67.5, -58.5, R_(0.45)), { w: 0.9, h: 1.35, y0: yG, seed: 873, W });
    bandWall(1, 874);
    hedgeV(SA(-36), lane(-39.5, -30.5, R_(0.45)), { w: 0.9, h: 1.3, y0: yG, seed: 875, W });
    addEdgeWater(-58, -46.5, 1);                                                    // the bank behind the right wall is pond
    for (let a = -58; a < -46.5; a += 0.6) {
      if (TRAPS.chutes.some((c) => Math.abs(a - c) < 1.9)) continue;               // the run-outs stay clear
      const m = 1 + Math.floor(rng() * 3), [ra, rb] = abAt(a, hwAt(a) + 1.6 + rng() * 1.6); for (let j = 0; j < m; j++) PW(rng() < 0.4 ? 'reed' : 'tallgrass', ra + (rng() - 0.5) * 0.6, rb + (rng() - 0.5) * 0.6, 0.9 + 0.3 * rng());
    }
    // the chutes: walled gullies down the slope, a heap of boulders at the top, scuffed rock streaks on the floor
    for (const c of TRAPS.chutes) {
      for (const sd of [-1, 1]) { const pts = []; for (let lat = -(hwAt(c) + 0.95); lat >= -12.01; lat -= 1) pts.push(abAt(c + sd * (LIP + 0.25), lat)); stoneWall(SA(c), pts, { w: 0.75, h: 0.9, y0: yG, seed: Math.round(880 - c * sd), W }, 0.6); }
      for (let k = 0; k < 5; k++) {
        const [pa, pb] = abAt(c + (k - 2) * 0.55 + (rng() - 0.5) * 0.3, -(hwAt(c) + 9.6 + (k & 1) * 0.9 + rng() * 0.5)), [x, z] = toW(pa, pb), rr = 0.55 + rng() * 0.3;
        SA(pa).rock(rr, x, yG(pa, pb) + rr * 0.55, z, mixC(P2.rockW, P2.rockWL, 0.3 * rng()), { d: 1, sq: 0.85, l: L.rock, c2: [...P2.mossTop, (v) => smooth(0.3 * rr, 0.8 * rr, v.y) * 0.7] });
      }
      for (let lat = -(hwAt(c) + 1.2); lat > -11; lat -= 0.7) {
        const [pa, pb] = abAt(c + (rng() - 0.5) * 1.4, lat), [x, z] = toW(pa, pb);
        SA(pa).box(0.16 + rng() * 0.2, 0.03, 0.5 + rng() * 0.5, x, yG(pa, pb) + 0.04, z, mixC(P2.rockWD, P2.rockWL, 0.35 + 0.4 * rng()), { l: L.rock, r: [0, Math.PI / 4 + Math.PI / 2, 0], jit: 0.04 });
      }
    }
    // scorch under each jet: soot patches across the lane along the jet line, a soot fan on the wall round the nozzle
    for (const [va, side] of [[TRAPS.ventL, -1], [TRAPS.ventR, 1], [TRAPS.combo, 1]]) {
      const hw = hwAt(va);
      for (let k = 0; k < 16; k++) {
        const lat = side * (hw - (k / 15) * 2 * hw) + (rng() - 0.5) * 0.3, da = (rng() - 0.5) * 0.9 * (1 - 0.4 * k / 15), [pa, pb] = abAt(va + da, lat), [x, z] = toW(pa, pb);
        SA(pa).box(0.35 + rng() * 0.45, 0.012, 0.3 + rng() * 0.4, x, W.heightAB(pa, pb) + 0.058, z, mixC([0.012, 0.01, 0.009], P2.flagD, 0.12 + 0.25 * rng() + 0.3 * k / 15), { l: L.dirt, r: [0, rng() * TAU, 0], jit: 0 });
      }
      const [pa, pb] = abAt(va, side * (hw - 0.1)), [x, z] = toW(pa, pb);
      SA(pa).box(0.06, 1.15, 1.25, x, W.heightAB(pa, pb) + 0.7, z, [0.015, 0.013, 0.012], { l: L.rock, r: [0, Math.PI / 4, 0], jit: 0.02 });
    }
    // r4: the hill left of the lane: outcrops, grass and golden tufts, pines further up (it read as an empty plateau)
    for (let a = -88.5; a < -60; a += 1.5 + rng() * 1.1) {                          // causeway end only (triangle budget by the band)
      if (TRAPS.chutes.some((c) => Math.abs(a - c) < 2.2)) continue;
      const [pa, pb] = abAt(a, -(hwAt(a) + 3 + rng() * 14)), y = yG(pa, pb); if (W.landEx(pa, pb) > -1) continue;
      const r0 = rng();
      if (r0 < 0.35) { const [x, z] = toW(pa, pb), rr = 0.45 + rng() * 0.6; SA(pa).rock(rr, x, y + rr * 0.3, z, mixC(P2.rockWD, P2.rockW, 0.3 + 0.5 * rng()), { d: 1, sq: 0.7, l: L.rock, c2: [...P2.mossTop, (v) => smooth(0.2 * rr, 0.6 * rr, v.y) * 0.8] }); for (let j = 0; j < 3; j++) { const qa = pa + (rng() - 0.5) * 1.6, qb = pb + (rng() - 0.5) * 1.6; if (W.landEx(qa, qb) < -0.6) P(rng() < 0.5 ? 'tallgrass' : 'gold', qa, qb, groundY(qa, qb), 0.7 + 0.4 * rng()); } }
      else if (r0 < 0.75) for (let j = 0; j < 4; j++) { const qa = pa + (rng() - 0.5) * 2, qb = pb + (rng() - 0.5) * 2; if (W.landEx(qa, qb) < -0.6) P(rng() < 0.45 ? 'gold' : rng() < 0.6 ? 'tallgrass' : 'clover', qa, qb, groundY(qa, qb), 0.7 + 0.5 * rng()); }
      else if (rng() < 0.6) { const t = conePine(SA(pa), pa, pb, 1800 + Math.floor(rng() * 1e4), 3.8 + rng() * 2.6, y); W.record.push({ what: 'pine', x: t.x, z: t.z, y, support: 'ground' }); }
    }
    // behind the verges: pines on the slope, shrubs toward the shore
    for (let a = -88; a < -33; a += 2.6 + rng() * 1.5) {
      if (TRAPS.chutes.some((c) => Math.abs(a - c) < 2.6)) continue;
      const [pa, pb] = abAt(a, -(hwAt(a) + 2.4 + rng() * 7)); const y = yG(pa, pb);
      if (W.landEx(pa, pb) < -0.8) { const t = conePine(SA(pa), pa, pb, 1200 + Math.floor(rng() * 1e4), 4.2 + rng() * 2.6, y); W.record.push({ what: 'pine', x: t.x, z: t.z, y, support: 'ground' }); }
      // r3: right of the lane a dark forest strip (pines and shrub masses), not black void
      if (a < -60 || a > -44) for (let j = 0; j < 2; j++) {
        const [qa, qb] = abAt(a + j * 1.4, hwAt(a) + 2.8 + rng() * 3.6), qy = yG(qa, qb); if (W.landEx(qa, qb) > -0.9) continue;
        if (j === 0 && rng() < 0.75) { const t = conePine(SA(qa), qa, qb, 1500 + Math.floor(rng() * 1e4), 3.6 + rng() * 2.4, qy); W.record.push({ what: 'pine', x: t.x, z: t.z, y: qy, support: 'ground' }); }
        else shrub(SA(qa), qa, qb, 0.8 + rng() * 0.5, 1600 + Math.floor(rng() * 1e4), qy);
      }
      if (a < -59 || a > -46) { const [sa, sb] = abAt(a + 1, hwAt(a) + 1.6 + rng()); if (W.landEx(sa, sb) < -0.6) shrub(SA(sa), sa, sb, 0.6 + rng() * 0.3, 1300 + Math.floor(rng() * 1e4), yG(sa, sb)); }
    }
  }

  // ------------------------------------------------------------------------------------------- lavender terraces
  {
    const lineL = (k, a0 = TERR.a0 + 0.5, a1 = TERR.a1 - 0.3) => { const pts = []; for (let a = a0; a <= a1 + 1e-6; a += 1) pts.push(abAt(a, -(hwAt(a) + k))); return pts; };
    // retaining walls at each step (the first one also closes the corridor edge)
    [0.6, 3.0, 5.4].forEach((k, i) => blockWall(lineL(k), 0.55 * i, 0.66, 0.55, i === 0));
    for (let a = TERR.a0 + 0.8; a < TERR.a1 - 0.4; a += 0.72) for (let st = 0; st < 3; st++) {   // r3: 0.5 → 0.72 (triangle budget by the arena)
      const lat = -(hwAt(a) + 1.8 + st * 2.4 + (rng() - 0.5) * 0.3), [pa, pb] = abAt(a, lat), y = 0.55 * (st + 1), gy = groundY(pa, pb);
      if (Math.abs(gy - y) > 0.12) continue;
      const kind = st === 0 && rng() < 0.3 ? 'lily' : rng() < 0.82 ? 'lavender' : 'tallgrass';
      P(kind, pa, pb, gy, 1.0 + 0.3 * rng());
      if (rng() < 0.22) { const [qa, qb] = abAt(a + 0.25, lat - 0.55), qy = groundY(qa, qb); if (Math.abs(qy - y) < 0.12) P(rng() < 0.85 ? 'lavender' : 'lily', qa, qb, qy, 0.85 + 0.3 * rng()); }
    }
    // lamps along both path edges; a low wall and reeds on the pond side
    for (let a = TERR.a0 + 2; a < TERR.a1 - 1; a += 5.5) { lampPost(...abAt(a, -(hwAt(a) + 0.15)), 'terraces'); lampPost(...abAt(a + 2.7, hwAt(a + 2.7) + 0.2), 'terraces'); }
    blockWall((() => { const pts = []; for (let a = TERR.a0; a <= TERR.a1; a += 1) pts.push(abAt(a, hwAt(a) + 0.65)); return pts; })(), 0, 0.5, 0.5, true);
    for (let a = TERR.a0; a < TERR.a1 + 1; a += 0.7) { const [ra, rb] = abAt(a, hwAt(a) + 2.2 + rng() * 1.6); if (W.landEx(ra, rb) > 0.4) PW(rng() < 0.4 ? 'reed' : 'tallgrass', ra, rb, 0.9 + 0.4 * rng()); }
    for (let k = 0; k < 9; k++) { const a = TERR.a0 + 1 + k * 1.9, [pa, pb] = abAt(a, -(hwAt(a) + 9 + rng() * 3)), y = groundY(pa, pb); const t = conePine(SA(pa), pa, pb, 1400 + k, 4 + rng() * 2.5, y); W.record.push({ what: 'pine', x: t.x, z: t.z, y, support: 'ground' }); }
  }

  // ------------------------------------------------------------------------------------------- bridge, courtyard (boss)
  {
    const S = SA(-5), q = [0, Math.PI / 4, 0];
    // bridge: stone slabs on two piers, low parapets
    for (let a = BRIDGE.a0; a < BRIDGE.a1; a += 0.6) { const [x, z] = toW(a + 0.3, BRIDGE.b); S.box(BRIDGE.hb * 2 + 0.1, 0.18, 0.56, x, BRIDGE.y - 0.09, z, mixC(P2.flag, P2.flagD, rng() * 0.7), { l: L2L.flag, r: q, jit: 0.04 }); }
    for (const a of [BRIDGE.a0 + 1.2, BRIDGE.a1 - 1.2]) { const [x, z] = toW(a, BRIDGE.b); S.box(BRIDGE.hb * 2 - 0.4, 2.0, 0.8, x, BRIDGE.y - 1.1, z, P2.blockD, { l: L2L.dstone, r: q }); }
    for (const s of [-1, 1]) {
      const [x, z] = toW((BRIDGE.a0 + BRIDGE.a1) / 2, BRIDGE.b + s * (BRIDGE.hb + 0.12));
      S.box(0.26, 0.5, BRIDGE.a1 - BRIDGE.a0, x, BRIDGE.y + 0.25, z, P2.cwall, { l: L.mason, r: q });
      putOb({ type: 'box', x, z, hx: 0.15, hz: (BRIDGE.a1 - BRIDGE.a0) / 2, rot: -Math.PI / 4, y0: -1, y1: 1.0, proj: false, kind: 'rail' });
    }
    // courtyard: block faces down to the water, paving, parapets, gate pillars with lamps, arena pillars, corner lamps
    const faces = [[COURT.a0, COURT.b0, COURT.a0, COURT.b1], [COURT.a0, COURT.b1, COURT.a1, COURT.b1], [COURT.a1, COURT.b1, COURT.a1, COURT.b0], [COURT.a1, COURT.b0, COURT.a0, COURT.b0]];
    for (const [a0, b0, a1, b1] of faces) {
      const len = Math.hypot(a1 - a0, b1 - b0), n = Math.ceil(len / 1.1);
      for (let k = 0; k < n; k++) for (let row = 0; row < 4; row++) {
        const t = (k + 0.5 + (row & 1) * 0.5) / n; if (t > 1) continue;
        const a = lerp(a0, a1, t), b = lerp(b0, b1, t), [x, z] = toW(a, b), y = -1.8 + row * 0.46;
        const along = Math.abs(a1 - a0) > 0.1 ? [len / n - 0.04, 0.6] : [0.6, len / n - 0.04];
        S.box(along[1], 0.42, along[0], x, y + 0.21, z, mixC(mixC(P2.blockD, P2.block, rng()), P2.blockL, rng() < 0.15 ? 0.5 : 0), { l: L2L.dstone, r: q, jit: 0.04 });
      }
    }
    paving(COURT.a0, COURT.a1, COURT.b0, COURT.b1, 1.0, (a, b) => {
      const path = Math.abs(b - ARENA.b) < 2, ring = Math.abs(Math.hypot(a - ARENA.a, b - ARENA.b) - 5.2) < 0.55;
      return ring ? mixC(P2.cope, P2.flag, 0.4) : path ? mixC(P2.flag, P2.cope, 0.3 * rng()) : mixC(P2.flag, P2.flagD, 0.3 + rng() * 0.6);
    });
    const wall = (pts) => blockWall(pts, 0, 0.72, 0.6, true);
    wall([[COURT.a0 + 0.35, COURT.b0 + 0.35], [COURT.a1 - 0.35, COURT.b0 + 0.35]]);
    wall([[COURT.a0 + 0.35, COURT.b1 - 0.35], [COURT.a1 - 0.35, COURT.b1 - 0.35]]);
    wall([[COURT.a0 + 0.35, COURT.b0 + 0.35], [COURT.a0 + 0.35, BRIDGE.b - 2.4]]);
    wall([[COURT.a0 + 0.35, BRIDGE.b + 2.4], [COURT.a0 + 0.35, COURT.b1 - 0.35]]);
    wall([[COURT.a1 - 0.3, COURT.b0 + 0.35], [COURT.a1 - 0.3, ST.b0 - 0.25]]);
    wall([[COURT.a1 - 0.3, ST.b1 + 0.25], [COURT.a1 - 0.3, COURT.b1 - 0.35]]);
    for (const s of [-1, 1]) {                                                       // gate: two pillars, a lintel, lamps
      const b = BRIDGE.b + s * 2.25, a = COURT.a0 + 0.35, [x, z] = toW(a, b);
      S.box(0.8, 2.6, 0.8, x, 1.3, z, mixC(P2.cwall, P2.wallL, 0.3), { l: L.mason, r: q }); S.box(0.95, 0.16, 0.95, x, 2.68, z, P2.cope, { l: L.mason, r: q });
      S.box(0.36, 0.38, 0.36, x, 2.95, z, P2.lampHot, { emis: 0.55, jit: 0, r: q }); S.box(0.5, 0.08, 0.5, x, 3.18, z, P2.iron, { l: L.metal, jit: 0, r: q });
      putOb({ type: 'circle', x, z, r: 0.55, y0: -1, y1: 3.2, kind: 'gatePillar' });
      W.lights.push({ x, y: 2.95, z, color: 0xffb868, intensity: 4.5, range: 7, flicker: 1, kind: 'gateLamp', where: 'court' });
    }
    { const [x0, z0] = toW(COURT.a0 + 0.35, BRIDGE.b - 2.25), [x1, z1] = toW(COURT.a0 + 0.35, BRIDGE.b + 2.25); S.seg([x0, 3.3, z0], [x1, 3.3, z1], 0.14, 0.14, P2.woodD, { n: 4, l: L.wood }); }
    // boss room (user notes 2026-11-27): the walled courtyard; its two openings (courtyard gate, top of the stairs) get
    // an iron-and-bramble gate that bossroom.js raises when the hero is 1 u inside. Gate boxes off until then.
    {
      const room = W.arena.room = { a0: COURT.a0 + 0.35, a1: COURT.a1 - 0.3, b0: COURT.b0 + 0.45, b1: COURT.b1 - 0.45, style: 'bramble', gates: [] };
      for (const [a, b0, b1, side] of [[room.a0, BRIDGE.b - 2.65, BRIDGE.b + 2.65, 'in'], [room.a1, ST.b0 - 0.55, ST.b1 + 0.55, 'out']]) {
        const [x, z] = toW(a, (b0 + b1) / 2);
        room.gates.push({ a, b0, b1, side, y: 0, o: putOb({ type: 'box', x, z, hx: (b1 - b0) / 2, hz: 0.3, rot: -Math.PI / 4, y0: -1, y1: 3.4, kind: 'bossGate', move: false, proj: false }) });
      }
    }
    for (let k = 0; k < 6; k++) {
      const ang = k / 6 * TAU + 0.52, rad = k % 2 ? 6.2 : 7.0;
      put('pillar', ARENA.a + Math.cos(ang) * rad * 0.92, ARENA.b + Math.sin(ang) * rad * 1.08, { rot: rng() * 6, broken: k % 3 === 0 });
    }
    for (const [a, b] of [[COURT.a0 + 1.3, COURT.b0 + 1.3], [COURT.a0 + 1.3, COURT.b1 - 1.3], [COURT.a1 - 1.3, COURT.b0 + 1.3], [COURT.a1 - 1.3, COURT.b1 - 1.3]]) lampPost(a, b, 'court');
    W.lights.push({ ...(([x, z]) => ({ x, z }))(toW(ARENA.a, ARENA.b)), y: 6, color: 0xb8d0ff, intensity: 5, range: 16, flicker: 0, kind: 'arenaFill' });
    // reeds round the courtyard and the island
    for (let k = 0; k < 70; k++) {
      const a = r(-16, 24), b = r(-26, 4), ex = W.landEx(a, b);
      if (inRect(a, b, COURT, 0.8) || inRect(a, b, I, 0.8) || inRect(a, b, { a0: ST.a0 - 0.5, a1: I.a0, b0: ST.b0 - 0.8, b1: ST.b1 + 0.8 }) || ex < 0.8) continue;
      if (a > BRIDGE.a0 - 1 && a < BRIDGE.a1 + 1 && Math.abs(b - BRIDGE.b) < 3.2) continue;
      const m = 2 + Math.floor(rng() * 3); for (let j = 0; j < m; j++) PW(rng() < 0.35 ? 'reed' : 'tallgrass', a + (rng() - 0.5) * 0.8, b + (rng() - 0.5) * 0.8, 0.9 + 0.5 * rng());
    }
  }

  // ------------------------------------------------------------------------------------------- garden island (B)
  {
    const nL = W.lights.length;
    buildGarden(SA(12), W, W.lights);
    for (let i = nL; i < W.lights.length; i++) W.lights[i].where = W.lights[i].where || 'garden';
  }

  // ------------------------------------------------------------------------------------------- sprouts everywhere on the moss
  {
    const acc = (a, b) => !W.onPath(a, b, 0.25) && W.landEx(a, b) < -0.4 && !inRect(a, b, COURT, 0.6) && !inRect(a, b, LANDING, 0.3) && !(W.excessAB(a, b) > 0.2 && W.excessAB(a, b) < 1.6 && a > HEDGE.a0 && a < HEDGE.a1)
      && Math.abs(groundY(a, b) - latticeH(a, b)) < 0.01 && !(a > TERR.a0 && a < TERR.a1 && W.excessAB(a, b) > 0.3);
    sproutDrifts(plant, { a0: -205, a1: -141, b0: -26, b1: 26, n: 2600, seed: 391, accept: acc, y: latticeH });
    sproutDrifts(plant, { a0: -141, a1: -16, b0: -16, b1: 14, n: 900, seed: 393, accept: acc, y: latticeH });
    // r3: B's edge spill: grass and leafy mounds leaning over the path and plaza edges (not in the trap lane, not by the
    // arena gate where the triangle budget is spent; plaza edges sparser)
    const spillSkip = (a, b) => a > HEDGE.a0 - 1 || inRect(a, b, LANDING, 0.05) || inRect(a, b, COURT, 0.3) || a < LANDING.a0;   // meadow, causeway, landing rim only
    W.spill = edgeSpill(W, plant, { seed: 911, p: 0.5, skip: spillSkip }) + edgeSpill(W, plant, { seed: 913, s1: 0, p: 0.3, rects: [LANDING], skip: spillSkip });
    // B's fallen petals on the two plazas (flat decals lying on the paving top, ~5 triangles each): break up the middle
    const onPave = (a, b) => W.heightAB(a, b) + 0.04;
    scatterPetals({ a0: COURT.a0 + 0.8, a1: COURT.a1 - 0.8, b0: COURT.b0 + 0.9, b1: COURT.b1 - 0.9 }, 170, onPave, 473);
    scatterPetals({ a0: LANDING.a0 + 0.4, a1: LANDING.a1 - 0.3, b0: LANDING.b0 + 0.4, b1: LANDING.b1 - 0.4 }, 70, onPave, 479);
  }

  // ------------------------------------------------------------------------------------------- encounters
  {
    const ENC = [
      { a: -189, mix: [['slime', 2]], section: 1, area: 'meadow' },
      { a: -176, mix: [['slime', 2], ['goblin', 1], ['bat', 1]], section: 1, area: 'meadow' },
      { a: -163, mix: [['goblin', 2], ['bat', 2]], section: 1, area: 'meadow' },
      { a: -150, mix: [['archer', 1], ['goblin', 2], ['wisp', 1]], section: 1, area: 'meadow' },
      { a: -122, mix: [['bat', 3], ['wisp', 1]], section: 2, area: 'causeway' },
      { a: -100, mix: [['wisp', 2], ['slime', 1, { big: true }], ['bat', 1]], section: 2, area: 'causeway' },
      { a: -26, mix: [['archer', 2], ['imp', 1], ['goblin', 1]], section: 3, area: 'terraces' },
      { a: -20.5, mix: [['wisp', 1], ['bat', 2], ['goblin', 2]], section: 3, area: 'terraces' },
      { a: ARENA.a, mix: [['golem', 1]], section: 4, boss: true, area: 'court' },
    ];
    const RANGED = new Set(['archer', 'imp', 'wisp', 'golem']), kinds = ['crate2', 'rockC', 'block', 'crate'];
    const freeSpot = (x, z, rad) => !W.insideObstacle(x, z, rad, null, 'move');
    ENC.forEach((e, idx) => {
      const p = e.boss ? (() => { const [x, z] = toW(ARENA.a, ARENA.b); return { x, z, y: 0, s: W.sAt(x, z) }; })() : W.at(e.a, 0);
      const hw = e.boss ? ARENA.r : W.roadAt(p.s).hw;
      const enc = { id: idx, x: p.x, z: p.z, y: p.y, s: p.s, t: W.roadT(p.x, p.z), r: e.boss ? 13 : Math.min(12, hw + 5), mix: e.mix, section: e.section, area: e.area, boss: !!e.boss, done: false, cover: [],
        kinds: e.mix.map((m) => m[0]), night: true, hw };
      enc.ranged = e.mix.some((m) => RANGED.has(m[0]));
      if (enc.ranged && !e.boss) {
        for (const [ds, lat] of [[-5.2, -1.9], [-4.6, 2.2], [-0.5, 4.4], [-4.9, 0.3]]) {
          if (enc.cover.length >= 3) break;
          const q = W.atS(p.s + ds, 0), hq = q.hw || 4, Lt = clamp(lat, -(hq - 1.3), hq - 1.3), c = W.atS(p.s + ds, Lt);
          if (!freeSpot(c.x, c.z, 1.2) || W.excess(c.x, c.z) > -1.0) continue;
          const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < 4.05 || d > 5.95) continue;
          const ks = e.area === 'terraces' ? ['rockC', 'block'] : kinds, [ca, cb] = toAB(c.x, c.z), kind = ks[(idx + enc.cover.length) % ks.length];   // r2: no crates by the crate-stack marker
          const pr = put(kind, ca, cb, { rot: kind === 'block' || kind === 'crate2' ? Math.atan2(q.tx, -q.tz) : rng() * 6.28, cover: true });
          enc.cover.push(pr.obstacle.id);
        }
      }
      W.encounters.push(enc);
    });
  }

  // ------------------------------------------------------------------------------------------- trap slots
  {
    const spikeRow = (a, row, phase) => { for (const lat of [-2, 0, 2]) { const q = W.at(a, lat); W.trapSlots.push({ kind: 'spikes', x: q.x, z: q.z, y: q.y, w: 2, d: 2, rot: Math.atan2(q.tx, q.tz), rattle: 0.6, up: 0.8, period: 2.8, phase, damage: 12, fixed: true, row }); } };
    const vent = (a, side, phase) => {
      // r4: the nozzle sits 0.6 u inside the stone wall: the drawn jet starts 0.6 u out from the nozzle (traps.js), so
      // it now begins at the wall face and runs into the far wall (no dark strip by the wall); the hit runs from the
      // nozzle, so the whole lane was and is covered
      const hw = hwAt(a), q = W.at(a, side * (hw + 0.75)), tgt = W.at(a, -side * (hw + 0.6)), l = Math.hypot(tgt.x - q.x, tgt.z - q.z);
      W.trapSlots.push({ kind: 'fire', x: q.x, z: q.z, y: q.y + 0.6, dirX: (tgt.x - q.x) / l, dirZ: (tgt.z - q.z) / l, length: l, every: 3, burn: 1.2, phase, damage: 15, fixed: true });
    };
    spikeRow(TRAPS.spikes, 'A', 0.0);
    vent(TRAPS.ventL, -1, 0.0); vent(TRAPS.ventR, 1, 1.5);
    { const q = W.at(TRAPS.log, 0); W.trapSlots.push({ kind: 'log', x: q.x, z: q.z, y: q.y, axisX: q.tx, axisZ: q.tz, span: 7, height: 4.2, period: 2.4, amp: 1.05, damage: 10, knock: 7, fixed: true }); }
    TRAPS.chutes.forEach((c, k) => {
      const path = []; for (let lat = -11; lat <= hwAt(c) + 2.6 + 1e-6; lat += 1) { const q = W.at(c, lat); path.push([q.x, q.y, q.z]); }   // r2: out over the right lip into the pond
      W.trapSlots.push({ kind: 'boulders', path, every: k ? 3.4 : 4.0, speed: 7, radius: 0.9, damage: 20, warn: 1.0, fixed: true, chute: k });
    });
    spikeRow(TRAPS.combo, 'C', 1.2); vent(TRAPS.combo, 1, 0.6);                    // combination: a jet over a spike row
  }

  // ------------------------------------------------------------------------------------------- views
  {
    const V = (a, lat = 0, zoom) => { const v = W.at(a, lat); if (zoom) v.zoom = zoom; return v; };
    W.views = {
      landing: V(-205), meadow: V(-174), pond: V(-111), hedge: V(-78), terraces: V(-27.5), garden: V(7.2, 0, 1.05),
      boss: V(-12.5), goal: V(10.0), overview: V(-100, 0, 0.55), causeway: V(-139),
    };
    W.views.start = W.views.landing;
  }

  // ------------------------------------------------------------------------------------------- meshes
  // r3: ground-hugging triangles (terrain, path, paving, decals, the water bed) go into their own meshes that receive
  // shadows but cast none: the shadow pass was as big as the main pass (triangle budget)
  const isGround = (P, v) => { for (let k = v; k < v + 3; k++) { const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], g = latticeH(-(x + z) * SQ, (x - z) * SQ); if (y > g + 0.2 && y > 0.2) return false; } return true; };
  for (let i = 0; i < nCh; i++) for (const [kb, S] of tileSoups(soups[i], isGround)) {
    const m = new THREE.Mesh(S.build(), MAT.world); m.castShadow = !/g$/.test(String(kb)); m.receiveShadow = true; m.name = `l2chunk${i}_${kb}`; group.add(m);
  }
  W.plantCounts = splitPlants(group);
  scene.add(group); W.group = group;
  W.corridorTex = makeCorridorTexture(W);
  W.checks = { spiralObjects: () => spiralCount(W) };
  return W;

  // ------------------------------------------------------------------------------------------- local helpers
  function lampPost(a, b, where, k = 1) {
    const y = groundY(a, b), S = SA(a), [x, z] = toW(a, b), q = [0, Math.PI / 4, 0];
    S.box(0.34 * k, 0.16, 0.34 * k, x, y + 0.08, z, P2.cwallD, { l: L.mason, r: q }); S.box(0.14 * k, 1.75 * k, 0.14 * k, x, y + 0.16 + 0.875 * k, z, P2.iron, { l: L.metal, jit: 0, r: q });
    const top = y + 0.16 + 1.75 * k;
    S.box(0.26 * k, 0.3 * k, 0.26 * k, x, top + 0.15 * k, z, P2.lampHot, { emis: 0.6, jit: 0, r: q }); S.box(0.36 * k, 0.07, 0.36 * k, x, top + 0.33 * k, z, P2.iron, { l: L.metal, jit: 0, r: q });
    putOb({ type: 'circle', x, z, r: 0.22, y0: y - 0.5, y1: top + 0.3, kind: 'lampPost' });
    const L0 = { x, y: top + 0.15, z, color: 0xffb060, intensity: 3.6 * k + 0.4, range: 6, flicker: 1, kind: 'lamp', where };
    W.lights.push(L0); W.record.push({ what: 'lamp', x, z, y, support: 'ground' });
    return L0;
  }
  /** Flagstone paving over a road-space rectangle: courses along b, staggered, stones of varying length. */
  function paving(a0, a1, b0, b1, st, colFn) {
    let row = 0;
    for (let a = a0; a < a1 - 0.01; a += st, row++) {
      const da = Math.min(st, a1 - a);
      let b = b0 - (row & 1 ? st * 0.5 : 0) * (0.6 + 0.8 * rng());
      while (b < b1 - 0.01) {
        const len = st * (0.7 + 0.7 * rng()), lo = Math.max(b0, b), hi = Math.min(b1, b + len); b += len; if (hi - lo < 0.15) continue;
        const ca = a + da / 2, cb = (lo + hi) / 2, [x, z] = toW(ca, cb);
        SA(ca).box(hi - lo - 0.05, 0.05 + 0.02 * rng(), da - 0.05, x, 0.025, z, colFn(ca, cb), { l: L2L.flag, rough: 0.8, r: [0, Math.PI / 4, 0], jit: 0.05 });
      }
    }
  }
  /** Dry block wall (garden style, cheaper than the rubble wall) along road-space points, bottom y0, height h, depth w. */
  function blockWall(pts, y0, h, w, solid) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], len = Math.hypot(a1 - a0, b1 - b0); if (len < 1e-3) continue;
      const S = SA((a0 + a1) / 2), [x0, z0] = toW(a0, b0), [x1, z1] = toW(a1, b1), yaw = Math.atan2(x1 - x0, z1 - z0), rows = Math.max(1, Math.round(h / 0.3)), rh = h / rows;
      for (let row = 0; row < rows; row++) {
        let t = (row & 1) * 0.3;
        if (t > 0) { const f = t / 2 / len; S.box(w, rh - 0.03, t - 0.03, lerp(x0, x1, f), y0 + row * rh + rh / 2, lerp(z0, z1, f), mixC(P2.cwallD, P2.cwall, rng()), { l: L.mason, r: [0, yaw, 0], jit: 0.04 }); }
        while (t < len - 0.01) {
          const bl = Math.min(len - t, 0.45 + rng() * 0.35), f = (t + bl / 2) / len;
          S.box(w * (0.94 + 0.08 * rng()), rh - 0.03, bl - 0.03, lerp(x0, x1, f), y0 + row * rh + rh / 2, lerp(z0, z1, f), mixC(mixC(P2.cwallD, P2.cwall, 0.4 + 0.6 * rng()), P2.wallL, rng() < 0.12 ? 0.5 : 0), { l: L.mason, r: [0, yaw, 0], jit: 0.04 });
          t += bl;
        }
      }
      S.box(w + 0.08, 0.08, len + 0.04, (x0 + x1) / 2, y0 + h + 0.04, (z0 + z1) / 2, mixC(P2.cope, P2.mossTop, 0.35 * rng()), { l: L.mason, r: [0, yaw, 0], jit: 0.03 });
      if (solid) putOb({ type: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: len / 2, hz: w / 2, rot: Math.atan2(z1 - z0, x1 - x0), y0: y0 - 1, y1: y0 + h + 0.4, kind: 'gardenWall' });
    }
  }
  /** Stone face of the quay from the paving down to the water bed along a road-space line (courses of blocks). */
  function quayFace(pts) {
    const S = SA(pts[0][0]), [[a0, b0], [a1, b1]] = pts, len = Math.hypot(a1 - a0, b1 - b0), n = Math.max(1, Math.ceil(len / 1.0));
    const [x0, z0] = toW(a0, b0), [x1, z1] = toW(a1, b1), yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let row = 0; row < 4; row++) for (let k = 0; k < n; k++) {
      const t = (k + 0.5 + (row & 1) * 0.5) / n; if (t > 1) continue;
      const y = -1.8 + row * 0.46, x = lerp(x0, x1, t), z = lerp(z0, z1, t);
      S.box(0.5, 0.42, len / n - 0.04, x, y + 0.21, z, mixC(mixC(P2.blockD, P2.block, rng()), P2.blockL, row === 3 ? 0.25 : 0), { l: L2L.dstone, r: [0, yaw, 0], jit: 0.04 });
    }
    S.box(0.56, 0.1, len + 0.04, (x0 + x1) / 2, 0.02, (z0 + z1) / 2, mixC(P2.cope, P2.flagD, 0.3), { l: L.mason, r: [0, yaw, 0], jit: 0.02 });   // kerb
  }
  /** A planked boat moored along road a at (a, b): pointed bow toward +a (ferry: square stern, a lantern pole). */
  function boat(S, ca, cb, len, beam, yawJ, ferry) {
    const NS = 9, y0 = WATER - 0.22, depth = 0.55, ring = (t, out) => {
      const u = 2 * t - 1, hb = beam / 2 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), u > 0 ? 1.7 : ferry ? 6 : 3)), 0.55);
      const sheer = 0.12 * u * u + (u > 0 ? 0.1 * u : 0), a = ca + u * len / 2;
      return { a, hb: Math.max(hb, ferry && u < 0 ? beam * 0.3 : 0.02), yT: y0 + depth + sheer, yB: y0, hbB: Math.max(hb * 0.55, 0.02) };
    };
    const pt = (a, b, y, c) => { const [x, z] = toW(a, b + (a - ca) * yawJ); return [x, y, z, c]; };
    const R = Array.from({ length: NS }, (_, k) => ring(k / (NS - 1)));
    const outer = mixC(P2.woodD, P2.wood, 0.35), inner = mulC(P2.woodD, 0.75), keel = mulC(P2.woodD, 0.55);
    const tri = (A, B, Cc, out) => { const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * out[0] + ny * out[1] + nz * out[2] < 0) S.tri(A, Cc, B, null, L2L.plank, 0.85); else S.tri(A, B, Cc, null, L2L.plank, 0.85); };
    for (let k = 0; k < NS - 1; k++) {
      const p = R[k], q = R[k + 1];
      for (const sd of [-1, 1]) {
        const [ox, oz] = toW(0, sd), oo = [ox, -0.3, oz], io = [-ox, 0.6, -oz];
        const A = pt(p.a, cb + sd * p.hbB, p.yB, outer), B = pt(q.a, cb + sd * q.hbB, q.yB, outer), Ct = pt(q.a, cb + sd * q.hb, q.yT, mulC(outer, 1.15)), D = pt(p.a, cb + sd * p.hb, p.yT, mulC(outer, 1.15));
        tri(A, B, Ct, oo); tri(A, Ct, D, oo);                                                       // outside planking
        const ii = 0.06, Ai = pt(p.a, cb + sd * (p.hbB - ii), p.yB + 0.08, inner), Bi = pt(q.a, cb + sd * (q.hbB - ii), q.yB + 0.08, inner);
        const Ci = pt(q.a, cb + sd * (q.hb - ii), q.yT - 0.02, mulC(inner, 1.3)), Di = pt(p.a, cb + sd * (p.hb - ii), p.yT - 0.02, mulC(inner, 1.3));
        tri(Ai, Bi, Ci, io); tri(Ai, Ci, Di, io);                                                   // inside planking (seen from above)
        S.seg(D.slice(0, 3), Ct.slice(0, 3), 0.045, 0.045, mixC(P2.wood, P2.goldT, 0.15), { n: 4, l: L.wood });   // gunwale
      }
      const fl = [pt(p.a, cb - p.hbB + 0.06, p.yB + 0.1, keel), pt(q.a, cb - q.hbB + 0.06, q.yB + 0.1, keel), pt(q.a, cb + q.hbB - 0.06, q.yB + 0.1, keel), pt(p.a, cb + p.hbB - 0.06, p.yB + 0.1, keel)];
      tri(fl[0], fl[1], fl[2], [0, 1, 0]); tri(fl[0], fl[2], fl[3], [0, 1, 0]);                    // floor boards
    }
    if (ferry) { const p = R[0], A = pt(p.a, cb - p.hb, p.yT, outer), B = pt(p.a, cb + p.hb, p.yT, outer), Cb = pt(p.a, cb + p.hbB, p.yB, outer), D = pt(p.a, cb - p.hbB, p.yB, outer); const [sx, sz] = toW(-1, 0), so = [sx, 0, sz]; tri(A, B, Cb, so); tri(A, Cb, D, so); }   // square stern
    for (const t of ferry ? [0.25, 0.5, 0.72] : [0.35, 0.62]) {                                 // thwarts (seats)
      const p = ring(t), [x, z] = toW(p.a, cb + (p.a - ca) * yawJ); S.box(p.hb * 2 - 0.1, 0.06, 0.22, x, p.yT - 0.12, z, mixC(P2.wood, P2.woodD, 0.3), { l: L2L.plank, r: [0, Math.PI / 4, 0], jit: 0 });
    }
    if (ferry) {
      const [lx, lz] = toW(ca + len * 0.34, cb + beam * 0.18); S.box(0.08, 1.6, 0.08, lx, y0 + depth + 0.85, lz, P2.iron, { l: L.metal, jit: 0 });
      S.box(0.22, 0.28, 0.22, lx, y0 + depth + 1.75, lz, P2.lampHot, { emis: 0.6, jit: 0 });
      W.lights.push({ x: lx, y: y0 + depth + 1.7, z: lz, color: 0xffb060, intensity: 3.4, range: 6, flicker: 1, kind: 'lamp', where: 'landing' });
      const [px, pz] = toW(ca - len * 0.2, cb - beam * 0.1); S.seg([px, y0 + 0.3, pz], [px + 0.9, y0 + 0.75, pz - 0.9], 0.04, 0.035, P2.woodD, { n: 4, l: L.wood });   // a pole laid inside
    }
    const [x, z] = toW(ca, cb); W.record.push({ what: ferry ? 'ferry' : 'boat', x, z, y: WATER, support: WATER });   // hull spans the waterline
  }
  function addEdgeWater(a0, a1, side) {
    for (let a = a0; a < a1; a += 2) {
      const aa = Math.min(a1, a + 2), [pa0, pb0] = abAt(a, side * (hwAt(a) + 1.6)), [pa1, pb1] = abAt(aa, side * (hwAt(aa) + 1.6));
      const [x0, z0] = toW(pa0, pb0), [x1, z1] = toW(pa1, pb1);
      putOb({ type: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: Math.hypot(x1 - x0, z1 - z0) / 2 + 0.05, hz: 1.6, rot: Math.atan2(z1 - z0, x1 - x0), y0: -3, y1: -0.2, proj: false, kind: 'water' });
    }
  }
  function drawProp(S, p) {
    const { x, y, z } = p, ry = -p.rot, q = [0, ry, 0];
    switch (p.draw || p.type) {
      case 'crate': S.box(1.2, 1.2, 1.2, x, y + 0.6, z, P2.wood, { l: L2L.plank, r: q }); for (const hy of [0.08, 1.12]) S.box(1.26, 0.12, 1.26, x, y + hy, z, P2.woodD, { l: L.wood, r: q }); break;
      case 'crate2': S.box(1.6, 1.15, 1.3, x, y + 0.58, z, P2.wood, { l: L2L.plank, r: q }); S.box(1.0, 0.85, 1.0, x, y + 1.58, z, mixC(P2.wood, P2.woodD, 0.3), { l: L2L.plank, r: [0, ry + 0.3, 0] }); S.box(1.66, 0.1, 1.36, x, y + 0.08, z, P2.woodD, { l: L.wood, r: q }); break;
      case 'barrel': S.cyl(0.45, 1.05, x, y + 0.53, z, P2.wood, { n: 10, l: L.wood }); for (const hy of [0.2, 0.88]) S.cyl(0.48, 0.07, x, y + hy, z, P2.iron, { n: 10, l: L.metal, rough: 0.5 }); break;
      case 'rockC': S.rock(1.0, x, y + 0.5, z, mixC(P2.rockW, P2.rockWL, rng() * 0.3), { sq: 0.8, d: 2, c2: [...P2.mossTop, (v) => smooth(0.2, 0.7, v.y)] }); S.rock(0.42, x + 0.6, y + 0.15, z + 0.3, P2.rockWD, { d: 1 }); break;
      case 'block': {                                                                    // r3: chipped courses, moss spilling over
        const sn = Math.sin(p.rot), cs = Math.cos(p.rot), along = (t, up, out = 0) => [x + cs * t - sn * out, y + up, z + sn * t + cs * out];   // box local x = (cos rot, sin rot)
        S.box(2.0, 0.58, 0.9, x, y + 0.29, z, mixC(P2.blockD, P2.block, 0.5 + 0.3 * rng()), { l: L2L.dstone, r: q, jit: 0.07 });
        for (const [t, l] of [[-0.52, 0.94], [0.5, 0.98]]) { const [bx, by, bz] = along(t, 0.84, (rng() - 0.5) * 0.06); S.ico(0.5, bx, by, bz, mixC(P2.block, P2.blockL, rng() * 0.45), { d: 1, sc: [l * 1.02, 0.6, 0.88], l: L2L.dstone, rough: 0.9, jit: 0.07, r: [0, ry + (rng() - 0.5) * 0.08, 0] }); }   // r4: rounded, worn top stones
        for (const t of [-0.98, 0.98]) { const [cx, cy, cz] = along(t, 1.08, 0.42 * (rng() < 0.5 ? -1 : 1)); S.rock(0.14, cx, cy, cz, P2.blockD, { d: 0, sq: 0.7 }); }   // chipped corners (dark)
        for (let k = 0; k < 5; k++) { const [mx, my, mz] = along(-0.85 + k * 0.42 + (rng() - 0.5) * 0.15, 1.13, (rng() - 0.5) * 0.3); S.ico(0.3 + 0.08 * rng(), mx, my, mz, mixC(P2.mossTop, P2.leafyL, 0.25 * rng()), { d: 1, sc: [1.25, 0.42, 1.2], l: L2L.moss, rough: 0.95, jit: 0.05 }); }
        for (let k = 0; k < 4; k++) { const t = -0.8 + k * 0.5 + rng() * 0.2, sd = k & 1 ? 1 : -1, hh = 0.25 + 0.35 * rng(), [dx, dy, dz] = along(t, 1.12 - hh / 2, sd * 0.46); S.box(0.24, hh, 0.06, dx, dy, dz, mixC(P2.mossTop, P2.mossC, 0.4), { l: L2L.moss, r: q, jit: 0.03 }); }   // moss hanging over the long faces
        break;
      }
      case 'shrine': {
        S.box(1.5, 0.28, 1.2, x, y + 0.14, z, P2.blockD, { l: L.mason, r: q }); S.box(1.0, 1.05, 0.8, x, y + 0.8, z, mixC(P2.cwall, P2.wallL, 0.3), { l: L.mason, r: q });
        const [nx, nz] = [Math.sin(p.rot) * 0.41, Math.cos(p.rot) * 0.41];
        S.box(0.46, 0.46, 0.06, x + nx, y + 0.9, z + nz, P2.lampHot, { emis: 0.25, jit: 0, r: q });
        S.box(1.25, 0.14, 1.05, x, y + 1.4, z, P2.cope, { l: L.mason, r: q }); S.cone(0.82, 0.62, x, y + 1.78, z, P2.tileD, { n: 4, l: L2L.tile, r: [0, ry + Math.PI / 4, 0] });
        S.box(0.12, 0.26, 0.12, x, y + 2.2, z, P2.goldT, { l: L.metal, rough: 0.4, jit: 0 }); break;
      }
      case 'pillar': {
        S.box(1.3, 0.3, 1.3, x, y + 0.15, z, P2.blockD, { l: L.mason, r: q });
        const h = p.broken ? 1.5 : 2.6; S.cyl(0.5, h, x, y + 0.3 + h / 2, z, mixC(P2.cwall, P2.wallL, 0.3), { n: 8, l: L.mason });
        if (!p.broken) S.box(1.15, 0.26, 1.15, x, y + 3.0, z, P2.cope, { l: L.mason, r: q }); else S.rock(0.4, x + 0.75, y + 0.2, z + 0.2, P2.cwall, { l: L.mason, d: 0 });
        S.cyl(0.62, 0.12, x, y + 0.36, z, P2.mossTop, { n: 8, l: L2L.moss, rt: 0.9 }); break;
      }
      case 'lantern': {                                                                  // stone lantern (checkpoint)
        const k = p.v ? 0.92 : 1.0, sn = Math.sin(p.rot), cs = Math.cos(p.rot);
        S.box(1.15 * k, 0.28, 1.15 * k, x, y + 0.14, z, P2.blockD, { l: L.mason, r: q }); S.box(0.82 * k, 0.26, 0.82 * k, x, y + 0.41, z, mixC(P2.cwallD, P2.cwall, 0.5), { l: L.mason, r: q });
        S.cyl(0.21 * k, 0.95, x, y + 1.0, z, mixC(P2.cwall, P2.wallL, 0.25), { n: p.v ? 8 : 6, l: L.mason, r: q });
        S.box(0.95 * k, 0.16, 0.95 * k, x, y + 1.55, z, P2.cope, { l: L.mason, r: q });
        S.box(0.5 * k, 0.48, 0.5 * k, x, y + 1.87, z, P2.lampHot, { emis: 0.35, jit: 0, r: q });                 // the light box
        for (const [u, w] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { const ox = (u * cs + w * sn) * 0.27 * k, oz = (-u * sn + w * cs) * 0.27 * k; S.box(0.1, 0.52, 0.1, x + ox, y + 1.87, z + oz, P2.cwallD, { l: L.mason, jit: 0, r: q }); }
        S.cone(0.86 * k, 0.5, x, y + 2.36, z, mixC(P2.cwall, P2.cwallD, 0.4), { n: 4, l: L.mason, r: [0, ry + Math.PI / 4, 0] });
        S.ico(0.13, x, y + 2.72, z, P2.cope, { d: 0, l: L.mason }); S.cyl(0.6 * k, 0.1, x, y + 0.56, z, P2.mossTop, { n: 8, l: L2L.moss, rt: 0.85 }); break;
      }
      case 'well': {
        S.cyl(0.95, 0.8, x, y + 0.4, z, mixC(P2.cwallD, P2.cwall, 0.45), { n: 12, l: L.mason }); S.cyl(1.02, 0.12, x, y + 0.86, z, P2.cope, { n: 12, l: L.mason, open: false });
        S.cyl(0.74, 0.04, x, y + 0.5, z, [0.004, 0.01, 0.012], { n: 12, l: L.rock, rough: 0.2 });                 // dark water inside
        const sn = Math.sin(p.rot), cs = Math.cos(p.rot);
        for (const sd of [-1, 1]) S.box(0.14, 2.0, 0.14, x + cs * 0.82 * sd, y + 1.0, z - sn * 0.82 * sd, P2.woodD, { l: L.wood, r: q });
        S.seg([x - cs * 0.9, y + 1.92, z + sn * 0.9], [x + cs * 0.9, y + 1.92, z - sn * 0.9], 0.07, 0.07, P2.wood, { n: 5, l: L.wood });
        S.box(0.2, 0.26, 0.2, x - cs * 0.3, y + 1.6, z + sn * 0.3, P2.lampHot, { emis: 0.45, jit: 0, r: q }); S.seg([x - cs * 0.3, y + 1.9, z + sn * 0.3], [x - cs * 0.3, y + 1.74, z + sn * 0.3], 0.02, 0.02, P2.iron, { n: 3, l: L.metal });
        S.cyl(0.18, 0.26, x + sn * 0.75, y + 1.05, z + cs * 0.75, P2.wood, { n: 7, l: L.wood }); break;                    // bucket on the rim
      }
      case 'crateStack': {                                                               // drawn 1.3× (shape scaled by p.s)
        const k = p.s || 1, sn = Math.sin(p.rot) * k, cs = Math.cos(p.rot) * k, y0 = y;
        const box = S.box.bind(S); S = Object.create(S); S.box = (w, h, d, bx, by, bz, c, o) => box(w * k, h * k, d * k, bx, y0 + (by - y0) * k, bz, c, o);
        for (const sd of [-1, 1]) { const cx = x + cs * 0.55 * sd, cz = z - sn * 0.55 * sd; S.box(1.0, 1.0, 1.0, cx, y + 0.5, cz, mixC(P2.wood, P2.woodD, sd > 0 ? 0.25 : 0), { l: L2L.plank, r: q }); S.box(1.05, 0.1, 1.05, cx, y + 0.95, cz, P2.woodD, { l: L.wood, r: q }); }
        S.box(0.9, 0.85, 0.9, x + cs * 0.15, y + 1.43, z - sn * 0.15, mixC(P2.wood, P2.goldT, 0.12), { l: L2L.plank, r: [0, ry + 0.35, 0] });
        S.box(0.12, 0.5, 0.12, x - cs * 0.15, y + 2.1, z + sn * 0.15, P2.iron, { l: L.metal, jit: 0 }); S.box(0.28, 0.32, 0.28, x - cs * 0.15, y + 2.38, z + sn * 0.15, P2.lampHot, { emis: 0.45, jit: 0, r: q });
        S.box(0.36, 0.06, 0.36, x - cs * 0.15, y + 2.58, z + sn * 0.15, P2.iron, { l: L.metal, jit: 0, r: q }); break;
      }
      case 'bollard': S.cyl(0.17, 0.55, x, y + 0.28, z, P2.iron, { n: 8, l: L.metal, rough: 0.6 }); S.cyl(0.22, 0.09, x, y + 0.6, z, mixC(P2.iron, P2.stoneD, 0.3), { n: 8, l: L.metal }); break;
      case 'fence': S.box(0.14, 1.0, 0.14, x, y + 0.5, z, mixC(P2.wood, P2.woodD, 0.5), { l: L.wood, r: q }); break;
      case 'post': case 'none': break;
      default: break;
    }
  }
}

// =====================================================================================================================
/** Split a soup's triangles into bands of road b (TILE_B wide) by centroid: smaller meshes, culled per tile. */
function tileSoups(S, isGround = null) {
  const out = new Map(), P = S.P;
  for (let v = 0; v + 2 < S.verts; v += 3) {
    const cx = (P[v * 3] + P[v * 3 + 3] + P[v * 3 + 6]) / 3, cz = (P[v * 3 + 2] + P[v * 3 + 5] + P[v * 3 + 8]) / 3, g = isGround && isGround(P, v), kb = g ? 'g' : Math.floor(((cx - cz) * SQ - LAT.b0 - 20) / TILE_B);   // r4: b edges at -24 / 6 (court in one tile)   // ground: one mesh per chunk (draw calls)
    let T = out.get(kb); if (!T) out.set(kb, (T = new Soup()));
    for (let k = v; k < v + 3; k++) { T.P.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); T.N.push(S.N[k * 3], S.N[k * 3 + 1], S.N[k * 3 + 2]); T.K.push(S.K[k * 3], S.K[k * 3 + 1], S.K[k * 3 + 2]); T.U.push(S.U[k * 2], S.U[k * 2 + 1]); T.S.push(S.S[k * 4], S.S[k * 4 + 1], S.S[k * 4 + 2], S.S[k * 4 + 3]); }
  }
  return out;
}

/** Split every 'plants:<kind>' InstancedMesh into one mesh per 30 u chunk of road a, frustum-culled (a mesh spanning the
 * whole level would be drawn in every frame), tiles of PCHUNK (a) × PTILE_B (b). Geometry and material are shared. Returns { kind: count }. */
function splitPlants(group) {
  const tmp = new THREE.Group(), counts = buildPlants(tmp), m4 = new THREE.Matrix4(), c = new THREE.Color(), p = new THREE.Vector3();
  for (const im of tmp.children.slice()) {
    if (!im.isInstancedMesh) { group.add(im); continue; }
    const buckets = new Map();
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, m4); p.setFromMatrixPosition(m4); const a = -(p.x + p.z) * SQ, b = (p.x - p.z) * SQ, k = Math.floor((a - LAT.a0 + 4) / PCHUNK) * 100 + Math.floor((b - LAT.b0 - 14) / PTILE_B);   // r4: tile edges at a -28 / 12 and b -30 / 14: arena, court and terraces road in one tile (draw calls)
      let l = buckets.get(k); if (!l) buckets.set(k, (l = [])); l.push(i);
    }
    for (const [k, list] of buckets) {
      const m = new THREE.InstancedMesh(im.geometry, im.material, list.length);
      list.forEach((src, j) => { im.getMatrixAt(src, m4); m.setMatrixAt(j, m4); if (im.instanceColor) { im.getColorAt(src, c); m.setColorAt(j, c); } });
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = false; m.receiveShadow = true; m.name = `${im.name}:${k}`; m.frustumCulled = true; m.computeBoundingSphere();
      if (m.boundingSphere) m.boundingSphere.radius += 2;
      group.add(m);
    }
    im.dispose();
  }
  return counts;
}

/** Distance outside the corridor as the tilt-shift field (R = excess / 40), road space (render.js atmo pass). */
function makeCorridorTexture(W) {
  const { NA, NB, EG, CELL } = W.grid, data = new Uint8Array(NA * NB * 4);
  for (let k = 0; k < NA * NB; k++) { data[k * 4] = clamp(EG[k] / 40, 0, 1) * 255; data[k * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, NA, NB, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  return { tex, a0: LAT.a0 - CELL / 2, b0: LAT.b0 - CELL / 2, sa: NA * CELL, sb: NB * CELL };
}

// ===================================================================================================== layout checks
const spiralCount = (W) => {
  let n = 0; if (W.group) W.group.traverse((o) => { if (/spiral/i.test(o.name || '')) n++; });
  return n + W.props.filter((p) => /spiral/i.test(p.type)).length;
};

/** Hit footprints of a trap (hero centre positions that get hit), as a test (x, z) → bool, plus its road span. */
function trapFootprint(W, list, r) {
  const t = list[0], m = r * 0.6;
  if (t.kind === 'spikes') {
    const fs = list.map((s) => { const c = Math.cos(s.rot), sn = Math.sin(s.rot); return (x, z) => { const dx = x - s.x, dz = z - s.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c; return Math.abs(lx) < s.w / 2 + m && Math.abs(lz) < s.d / 2 + m; }; });
    return { hit: (x, z) => fs.some((f) => f(x, z)), pts: list.map((s) => [s.x, s.z]), R: 1.6 };
  }
  if (t.kind === 'fire') {
    const R = 0.55 + r;
    return { hit: (x, z) => { const dx = x - t.x, dz = z - t.z, al = clamp(dx * t.dirX + dz * t.dirZ, 0, t.length), px = t.x + t.dirX * al, pz = t.z + t.dirZ * al; return (x - px) ** 2 + (z - pz) ** 2 < R * R; },
      pts: [[t.x, t.z], [t.x + t.dirX * t.length, t.z + t.dirZ * t.length]], R };
  }
  if (t.kind === 'log') {
    const nx = -t.axisZ, nz = t.axisX, reach = (t.height - 1.25) * Math.sin(t.amp) + 0.32 + r, half = 2.6 + r;
    return { hit: (x, z) => { const dx = x - t.x, dz = z - t.z; return Math.abs(dx * t.axisX + dz * t.axisZ) < reach && Math.abs(dx * nx + dz * nz) < half; }, pts: [[t.x, t.z]], R: reach + 0.5 };
  }
  if (t.kind === 'boulders') {
    const R = t.radius + r, P = t.path;
    const hit = (x, z) => { for (let k = 0; k < P.length - 1; k++) { const ax = P[k][0], az = P[k][2], ex = P[k + 1][0] - ax, ez = P[k + 1][2] - az, l2 = ex * ex + ez * ez || 1, f = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1); if ((x - ax - ex * f) ** 2 + (z - az - ez * f) ** 2 < R * R) return true; } return false; };
    return { hit, pts: P.map((p) => [p[0], p[2]]), R };
  }
  return null;
}

/** Trap groups (spike rows grouped) with their footprint and road span [sMin, sMax] (arc length). */
function trapGroups(W, r) {
  const groups = [];
  for (const s of W.trapSlots) {
    if (s.kind === 'spikes') { const g = groups.find((q) => q[0].kind === 'spikes' && q[0].row === s.row && s.row !== undefined); if (g) { g.push(s); continue; } }
    groups.push([s]);
  }
  const out = [];
  for (const list of groups) {
    const fp = trapFootprint(W, list, r); if (!fp) continue;
    let sMin = 1e9, sMax = -1e9;
    for (const [x, z] of fp.pts) { if (W.excess(x, z) > 2) continue; const s = W.sAt(x, z); sMin = Math.min(sMin, s); sMax = Math.max(sMax, s); }
    if (sMin > sMax) { const s = W.sAt(fp.pts[0][0], fp.pts[0][1]); sMin = sMax = s; }
    out.push({ list, fp, sMin: sMin - fp.R, sMax: sMax + fp.R });
  }
  return out;
}
/** Invisible movement blocks (kind 'water' along the shores) are switched off while a layout check runs: a verge only
 * counts as closed by what the player sees (stone, hedge, lip, real water depth). */
function withoutInvisible(W, fn) {
  const off = W.obstacles.filter((o) => o.kind === 'water' && o.move); for (const o of off) o.move = false;
  try { return fn(); } finally { for (const o of off) o.move = true; }
}

/** trapBypassable (r2): per trap, a 0.25 u flood fill from lane cells before the trap to lane cells after it over
 * PHYSICALLY walkable cells — the lane plus any land outside it (not water, not inside a seen obstacle, hero radius);
 * the corridor clamp is not used, so a gap in a verge counts. The trap footprint (for boulders the whole band: the path
 * from the top of the chute to the pond, ± boulder radius + hero radius) is blocked. Control: the same fill without
 * the footprint must get through. */
export function trapBypass(W) {
  const r = 0.38, cell = 0.25, out = [];
  withoutInvisible(W, () => {
    for (const { list, fp, sMin, sMax } of trapGroups(W, r)) {
      const pA = W.roadAt(sMin - 3.5), pB = W.roadAt(sMax + 3.5);
      const x0 = Math.min(pA.x, pB.x) - 13, x1 = Math.max(pA.x, pB.x) + 13, z0 = Math.min(pA.z, pB.z) - 13, z1 = Math.max(pA.z, pB.z) + 13;
      const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell), base = new Uint8Array(nx * nz), lane = new Uint8Array(nx * nz), sOf = new Float32Array(nx * nz), hitC = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, k = j * nx + i, s = W.sAt(x, z); sOf[k] = s;
        if (s < sMin - 7 || s > sMax + 7) continue;                               // window along the road
        const [a, b] = toAB(x, z), inLane = W.excessAB(a, b) + r * 0.6 <= 0;
        if (!inLane && !(W.excessAB(a, b) < 40 && W.heightAB(a, b) > WATER + 0.05)) continue;   // water is not walkable
        if (W.insideObstacle(x, z, r, null, 'move')) continue;
        base[k] = 1; lane[k] = inLane ? 1 : 0; if (fp.hit(x, z)) hitC[k] = 1;
      }
      const fill = (withTrap) => {
        const st = new Uint8Array(nx * nz), q = [];
        for (let k = 0; k < st.length; k++) if (base[k] && lane[k] && !(withTrap && hitC[k]) && sOf[k] < sMin - 1 && sOf[k] > sMin - 5) { st[k] = 1; q.push(k); }
        const starts = q.length; let outside = 0;
        while (q.length) {
          const k = q.pop(), i = k % nx, j = (k / nx) | 0; if (!lane[k]) outside++;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
            const kk = jj * nx + ii; if (st[kk] || !base[kk] || (withTrap && hitC[kk])) continue;
            if (lane[kk] && sOf[kk] > sMax + 1) return { starts, found: true, outside };
            st[kk] = 1; q.push(kk);
          }
        }
        return { starts, found: false, outside };
      };
      const withT = fill(true), ctrl = fill(false);
      // r4 gutter control: open a 1.2 u strip along one verge inside the footprint (a hero-wide gutter between wall and
      // hazard); the fill must then find the bypass on each side, else this check could not see such a gutter
      let caught = 0; const keep = hitC.slice();
      for (const sd of [-1, 1]) {
        for (let k = 0; k < hitC.length; k++) {
          if (!keep[k]) continue; const i = k % nx, j = (k / nx) | 0, x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, [a, b] = toAB(x, z), n = W.nearestAB(a, b);
          hitC[k] = lane[k] && n.side === sd && W.excessAB(a, b) > -1.2 ? 0 : 1;
        }
        if (fill(true).found) caught++;
        hitC.set(keep);
      }
      out.push({ kind: list[0].kind, s: +(((sMin + sMax) / 2) - W.road.s0).toFixed(1), n: list.length, starts: withT.starts, bypass: withT.found, control: ctrl.found, gutterCaught: caught, outsideCells: withT.outside });
    }
  });
  return { count: out.filter((t) => t.bypass).length, controlFailed: out.filter((t) => !t.control).length, gutterControlMissed: out.reduce((n, t) => n + 2 - t.gutterCaught, 0), traps: out };
}

/** vergeGaps (r2): along each trap stretch (its road span ± 2 u), on both sides, the band 0.1–1.5 u outside the lane
 * edge is sampled every 0.25 u; a station is closed when a seen obstacle (hedge, stone, lip, vent, post) or deep water
 * (bed ≥ 0.25 u under the surface) is in that band. An open run ≥ the hero's width (0.76 u) is a gap. */
export function vergeGaps(W) {
  const r = 0.38, gaps = [], per = [];
  withoutInvisible(W, () => {
    for (const { list, sMin, sMax } of trapGroups(W, r)) {
      for (const side of [-1, 1]) {
        let run = 0, runS = 0, n = 0;
        const flush = (s) => { if (run * 0.25 >= 2 * r) gaps.push({ kind: list[0].kind, side, s0: +(runS - W.road.s0).toFixed(1), len: +(run * 0.25).toFixed(2) }); run = 0; };
        for (let s = sMin - 2; s <= sMax + 2; s += 0.25, n++) {
          const p = W.roadAt(s); let closed = false;
          for (let d = 0.1; d <= 1.5 && !closed; d += 0.2) {
            const q = W.atS(s, side * (p.hw + d)), [a, b] = toAB(q.x, q.z);
            if (W.insideObstacle(q.x, q.z, 0.05, null, 'move') || W.heightAB(a, b) < WATER - 0.25) closed = true;
          }
          if (closed) flush(s); else { if (!run) runS = s; run++; }
        }
        flush(sMax + 2); per.push({ kind: list[0].kind, side, stations: n });
      }
    }
  });
  return { count: gaps.length, gaps: gaps.slice(0, 12), stretches: per.length };
}

/** chuteDrop: terrain drop from each boulder spawn (top of the chute) to the lane centre it crosses. */
function chuteDrops(W) {
  return W.trapSlots.filter((t) => t.kind === 'boulders').map((t) => {
    let lane = null; for (const p of t.path) { if (W.excess(p[0], p[2]) <= 0 && (!lane || Math.abs(W.excess(p[0], p[2]) + 3) < Math.abs(W.excess(lane[0], lane[2]) + 3))) lane = p; }
    return +(W.heightAt(t.path[0][0], t.path[0][2]) - (lane ? W.heightAt(lane[0], lane[2]) : 0)).toFixed(2);
  });
}

/** Surface a prop can stand on at road (a, b): any of ground, water, beds, island, decks (closest to y). */
function supportGap(W, a, b, y) {
  const c = [W.terrainAB(a, b), W.heightAB(a, b)];
  if (W.terrainAB(a, b) < WATER) c.push(WATER);
  for (const bd of BEDS) if (a > bd.a0 && a < bd.a1 && b > bd.b0 && b < bd.b1) c.push(I.top + 0.3);
  if (a > TERR.a0 - 1 && a < TERR.a1 + 1) for (const t of [0.55, 1.1, 1.65]) c.push(t);
  return Math.min(...c.map((v) => Math.abs(v - y)));
}

/** The walk from checkpoint 0 to the goal exists (corridor minus movement obstacles, hero radius, traps ignored):
 * 0.25 u flood fill over the whole road. → { ok, reachedS (furthest arc length reached), cells }. */
export function levelTraversable(W) {
  const r = 0.38, cell = 0.25, { RA, RB, N } = W.road;
  let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (let i = 0; i < N; i++) { a0 = Math.min(a0, RA[i]); a1 = Math.max(a1, RA[i]); b0 = Math.min(b0, RB[i]); b1 = Math.max(b1, RB[i]); }
  a0 -= 10; a1 += 10; b0 -= 12; b1 += 12;
  const na = Math.ceil((a1 - a0) / cell), nb = Math.ceil((b1 - b0) / cell), st = new Uint8Array(na * nb);
  const xz = (i, j) => toW(a0 + (i + 0.5) * cell, b0 + (j + 0.5) * cell);
  for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
    const a = a0 + (i + 0.5) * cell, b = b0 + (j + 0.5) * cell; if (W.excessAB(a, b) + r * 0.6 > 0) continue;
    const [x, z] = xz(i, j); if (!W.insideObstacle(x, z, r, null, 'move')) st[j * na + i] = 1;
  }
  const c = W.checkpoints[0], [sa, sb] = toAB(c.spawnX, c.spawnZ), g = W.goal, [ga, gb] = toAB(g.x + g.tx * 0.4, g.z + g.tz * 0.4);
  const idx = (a, b) => Math.floor((b - b0) / cell) * na + Math.floor((a - a0) / cell), k0 = idx(sa, sb), kg = idx(ga, gb);
  if (!st[k0]) return { ok: false, reason: 'spawn blocked' };
  const q = [k0]; st[k0] = 2; let best = 0, seen = 0;
  while (q.length) {
    const k = q.pop(), i = k % na, j = (k / na) | 0; seen++;
    if (k === kg) return { ok: true, cells: seen };
    if ((seen & 63) === 0) { const [x, z] = xz(i, j); best = Math.max(best, W.sAt(x, z)); }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= na || jj >= nb) continue; const kk = jj * na + ii; if (st[kk] !== 1) continue; st[kk] = 2; q.push(kk); }
  }
  return { ok: false, reachedS: +(best - W.road.s0).toFixed(1), goalCellOpen: st[kg] > 0, cells: seen };
}

/** All level-2 layout checks (C wires them into __check().gameplay). */
export function level2Checks(W = G.world) {
  const out = {};
  out.spiralObjects = spiralCount(W);
  out.trapBypassable = trapBypass(W);
  out.vergeGaps = vergeGaps(W);
  out.chuteDrop = chuteDrops(W);
  Object.assign(out.trapBypassable, { vergeGaps: out.vergeGaps.count, vergeGapList: out.vergeGaps.gaps, chuteDrop: out.chuteDrop });   // surfaced through main.js's trapBypassableDetail
  // plants on the walked path, plants and props floating or sunk (> 0.1 u off any surface)
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(); let onRoad = 0, floatN = 0; const roadList = [], floatList = [];
  if (W.group) W.group.traverse((o) => {
    if (!o.isInstancedMesh || !/^plants:/.test(o.name)) return;
    const flat = /^plants:petals/.test(o.name);                                       // petals are a flat decal: allowed on paving
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4); p.setFromMatrixPosition(m4); const [a, b] = toAB(p.x, p.z);
      if (!flat && W.onPath(a, b) && W.excessAB(a, b) < 0) { onRoad++; if (roadList.length < 8) roadList.push([o.name, +a.toFixed(1), +b.toFixed(1)]); }
      if (supportGap(W, a, b, p.y) > 0.1) { floatN++; if (floatList.length < 8) floatList.push([o.name, +a.toFixed(1), +b.toFixed(1), +p.y.toFixed(2)]); }
    }
  });
  for (const pr of W.props) { const [a, b] = toAB(pr.x, pr.z); if (supportGap(W, a, b, pr.y) > 0.1) { floatN++; if (floatList.length < 12) floatList.push([pr.type, +a.toFixed(1), +b.toFixed(1), +pr.y.toFixed(2)]); } }
  for (const rc of W.record) { const [a, b] = toAB(rc.x, rc.z); const gap = typeof rc.support === 'number' ? Math.abs(rc.y - rc.support) : supportGap(W, a, b, rc.y); if (gap > 0.1) { floatN++; if (floatList.length < 12) floatList.push([rc.what, +a.toFixed(1), +b.toFixed(1), +rc.y.toFixed(2)]); } }
  out.plantsOnRoad = { count: onRoad, sample: roadList };
  out.floatingProps = { count: floatN, sample: floatList };
  // lamps only on paths, the landing, the courtyard and the garden island
  const lamps = W.lights.filter((l) => /lamp|lantern/i.test(l.kind || '')), off = [];
  for (const l of lamps) {
    const [a, b] = toAB(l.x, l.z), ok = W.excessAB(a, b) < 1.6 || inRect(a, b, I, 0.5) || inRect(a, b, COURT, 0.5) || inRect(a, b, LANDING, 3) || (a < -206 && Math.abs(b) < 8);
    if (!ok) off.push([l.kind, +a.toFixed(1), +b.toFixed(1)]);
  }
  out.lampsOffPaths = { count: off.length, lamps: lamps.length, sample: off.slice(0, 8) };
  const mo = W.moon; out.moonInView = mo ? worldToScreen(mo.x, mo.y, mo.z).inView : false;
  out.traversable = levelTraversable(W);
  out.length = +W.road.length.toFixed(1);
  return out;
}
