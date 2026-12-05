// World layout, collision and queries. One spec drives rendering and collision (scenewright-gameplay principle 5): every prop
// placed here becomes an entry in `world.props` (drawn by worldmesh.js) AND, when it blocks, in `world.obstacles`.
//
// Road space: a = distance up the screen (toward the temple), b = to the right on screen. The camera has a fixed 45° yaw,
// so a/b map to world x/z by a 45° rotation: x = (b - a)/√2, z = (-a - b)/√2.
//
// Public API (used by game, monsters, projectiles, traps):
//   world.heightAt(x, z)                 walkable ground height (terrain, bridge deck)
//   world.corridorContains(x, z)         inside the play corridor (road tube of half-width hw(t))
//   world.roadT(x, z)                    progress 0..1 of the nearest road point
//   world.resolveCircle(x, z, r, out?)   slide a circle out of obstacles and back into the corridor → {x, z, hit}
//   world.segmentBlocked(x0, z0, x1, z1, r, y?, opts?)  first blocking obstacle on a swept segment → {o, f, x, z} | null
//   world.insideObstacle(x, z, r, y?)    obstacle overlapping a circle (for checks)
//   world.roadAt(s) / world.roadAtT(t)   point on the road by arc length / progress → {x, z, y, a, b, tx, tz, s, t}
//   world.obstacles, world.props, world.encounters, world.trapSlots, world.checkpoints, world.goal, world.arena, world.views
import { G, clamp, lerp, smooth, sat } from './state.js';
import { mulberry32 } from './lib/game-core.js';
import { fbm, vnoise } from './soup.js';

const SQ = Math.SQRT1_2;
export const toW = (a, b) => [(b - a) * SQ, (-a - b) * SQ];
export const toAB = (x, z) => [-(x + z) * SQ, (x - z) * SQ];

// Extents of the land slab in road space.
export const SLAB = { a0: -16, a1: 224, b0: -24, b1: 24, bottom: -18 };
export const STREAM = { a: 60, half: 3.3, water: -0.8, deck: 0.32, bridgeHalf: 1.75 };
// The stream comes out of the left cliff as a cascade: the gorge bed climbs from the water (b1) into the rock (b0).
export const FALLS = { b0: -17.5, b1: -12.5 };

// Road control points [a, b, height, halfWidth]. Switchbacks: three legs at a ≈ 134.5 / 142.5 / 150.
const CTRL = [
  [-12, 0, 0, 7], [0, 0, 0, 7], [10, 2.5, 0, 7.5], [22, -2.5, 0, 7.5], [34, 2.5, 0, 7.5], [44, -1, 0, 7.5], [52, 0, 0, 6.5],
  [56, 0, 0, 3.4], [60, 0, 0, 1.9], [64, 0, 0, 3.4],
  [70, -2, 0, 6.5], [80, -3, 0, 7.5], [90, 2.5, 0, 7.5], [100, -2.5, 0, 7.5], [108, 1.5, 0.1, 7], [116, 0, 0.5, 6.5],
  [122, -1, 0.9, 5.2], [127, -3, 1.1, 5.0], [131, -6, 1.3, 5.2],
  [133.5, -8.6, 1.5, 4.0], [134.5, 0, 2.1, 3.9], [135.5, 8.2, 2.7, 4.0], [139, 11, 3.1, 4.2],
  [142.5, 8.2, 3.5, 3.9], [142.5, 0, 4.1, 3.9], [143, -8.2, 4.7, 4.0], [146.5, -11, 5.1, 4.2],
  [150, -8.2, 5.5, 3.9], [150.5, 0, 6.1, 3.9], [151.5, 7.5, 6.6, 4.0], [156, 6, 7.0, 4.6], [162, 1.5, 7.2, 5.5],
  [168, 0, 7.2, 7], [176, 0, 7.2, 12], [186, 0, 7.2, 12.5], [196, 0, 7.2, 12], [202, 0, 7.2, 6], [208, 0, 7.2, 4.5], [214, 0, 7.2, 4],
];
export const SWITCH = { a0: 129, a1: 158, walls: [{ a: 138.5, b0: -13.5, b1: 6.4, y0: 2.5, y1: 4.4 }, { a: 146.4, b0: -6.4, b1: 13.5, y0: 4.1, y1: 6.0 }] };
export const TOWER = { a: 121, b: 9.5 };
export const TEMPLE = { gateA: 204, arenaA: 186, plazaA0: 168, plazaA1: 202, y: 7.2 };

const catmull = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

export function buildWorld() {
  const rng = mulberry32((G.seed ^ 0x5e7) >>> 0);
  const W = { props: [], obstacles: [], encounters: [], trapSlots: [], checkpoints: [], lights: [], rng };
  G.world = W;

  // ---------------------------------------------------------------- road samples (every ~0.5 u of arc length)
  const raw = [];
  for (let i = 0; i < CTRL.length - 1; i++) {
    const p0 = CTRL[Math.max(0, i - 1)], p1 = CTRL[i], p2 = CTRL[i + 1], p3 = CTRL[Math.min(CTRL.length - 1, i + 2)];
    const seg = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), n = Math.max(4, Math.ceil(seg * 4));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      raw.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t), lerp(p1[2], p2[2], t), lerp(p1[3], p2[3], smooth(0, 1, t))]);
    }
  }
  raw.push(CTRL[CTRL.length - 1].slice());
  // Resample evenly by arc length.
  const cum = [0]; for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = cum[cum.length - 1], STEP = 0.5, N = Math.ceil(total / STEP) + 1;
  const RA = new Float32Array(N), RB = new Float32Array(N), RH = new Float32Array(N), RW = new Float32Array(N), RS = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const s = Math.min(total, i * STEP); while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    RA[i] = lerp(raw[j][0], raw[j + 1][0], f); RB[i] = lerp(raw[j][1], raw[j + 1][1], f); RH[i] = lerp(raw[j][2], raw[j + 1][2], f); RW[i] = lerp(raw[j][3], raw[j + 1][3], f); RS[i] = s;
  }
  // Index the "start" of the run: s where a = 0 (the gate); progress t counts from there.
  let s0 = 0; for (let i = 0; i < N; i++) if (RA[i] >= 0) { s0 = RS[i]; break; }
  const sEnd = total;
  W.road = { RA, RB, RH, RW, RS, N, length: sEnd - s0, s0, total };
  const order = Array.from({ length: N }, (_, i) => i).sort((p, q) => RA[p] - RA[q]);
  const OA = Float32Array.from(order.map((i) => RA[i]));

  /** Nearest road sample in road space → {i, d, side} (side: +1 right of travel, -1 left). */
  function nearestAB(a, b, out = {}) {
    let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; if (OA[m] < a) lo = m + 1; else hi = m; }
    let best = 1e9, bi = 0;
    for (let k = lo; k < N; k++) { const da = OA[k] - a; if (da * da > best) break; const i = order[k], db = RB[i] - b, d = da * da + db * db; if (d < best) { best = d; bi = i; } }
    for (let k = lo - 1; k >= 0; k--) { const da = OA[k] - a; if (da * da > best) break; const i = order[k], db = RB[i] - b, d = da * da + db * db; if (d < best) { best = d; bi = i; } }
    // refine on the two neighbouring segments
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
    out.h = lerp(RH[ia], RH[ib], fr); out.hw = lerp(RW[ia], RW[ib], fr); out.s = lerp(RS[ia], RS[ib], fr);
    return out;
  }
  W.nearestAB = nearestAB;

  // ---------------------------------------------------------------- terrain height field (0.5 u grid in road space)
  const CELL = 0.5, NA = Math.round((SLAB.a1 - SLAB.a0) / CELL) + 1, NB = Math.round((SLAB.b1 - SLAB.b0) / CELL) + 1;
  const HG = new Float32Array(NA * NB), EG = new Float32Array(NA * NB), TG = new Float32Array(NA * NB);
  const nr = {};
  for (let j = 0; j < NB; j++) for (let i = 0; i < NA; i++) {
    const a = SLAB.a0 + i * CELL, b = SLAB.b0 + j * CELL;
    nearestAB(a, b, nr);
    const k = j * NA + i;
    EG[k] = nr.d - nr.hw; TG[k] = clamp((nr.s - s0) / (sEnd - s0), 0, 1);
    HG[k] = terrainHeight(a, b, nr);
  }
  function terrainHeight(a, b, n) {
    let h = n.h;
    const ex = n.d - n.hw, inSw = a > SWITCH.a0 && a < SWITCH.a1;
    // gentle meadow undulation, flattened on the road
    const und = (fbm(a * 0.09, b * 0.09, 3) - 0.5) * 1.1 * smooth(0.5, 4, n.d);
    h += und;
    // Corridor walls on the cliff side: a low rocky bank right at the edge, the tall cliff masses further out, so the
    // low sun's long shadows reach the verge but not the whole road (reads warm, not dark).
    let bankK, farK;
    if (inSw) { const fl = smooth(10.5, 14, Math.abs(b)); bankK = smooth(n.hw + 0.8, n.hw + 3.5, n.d) * fl; farK = smooth(n.hw + 8, n.hw + 16, n.d) * fl; }
    else if (n.side < 0) { bankK = smooth(n.hw + 0.6, n.hw + 3.2, n.d); farK = smooth(n.hw + 9, n.hw + 17, n.d); }
    else { bankK = 0; farK = 0; }
    h += bankK * (2.0 + 1.2 * fbm(a * 0.11 + 7, b * 0.13, 11)) + farK * (3.5 + 4.5 * fbm(a * 0.05 + 3, b * 0.07, 13));
    // right side: soft rise into the tree belt, then a slight fall toward the slab edge
    if (!inSw && n.side > 0) h += smooth(n.hw + 1, n.hw + 6, n.d) * 0.7 - smooth(n.hw + 9, n.hw + 18, n.d) * 0.8;
    // stream channel across the whole slab
    // banks wander (±0.45 u) so the water edge is not a ruled line; on the left the bed climbs as a cascade into the cliff
    // round 3: plus a slower ±0.55 u meander away from the bridge (|b| > 4.5, outside the corridor), so the north bank is
    // no longer one straight cut; the water obstacle boxes and the bridge approaches are unchanged
    const da = Math.abs(a - STREAM.a) - (vnoise(b * 0.55, a > STREAM.a ? 7 : 9, 17) - 0.5) * 0.9 * smooth(2.2, 4, Math.abs(b))
      - (vnoise(b * 0.21, a > STREAM.a ? 5 : 6, 19) - 0.5) * 1.1 * smooth(4.5, 7, Math.abs(b));
    const bed = -1.9 + 0.25 * vnoise(b * 0.5, 3, 5) + Math.max(0, FALLS.b1 - b) * 1.45;
    const ck = smooth(STREAM.half + 1.1, STREAM.half - 0.4, da + smooth(FALLS.b1, FALLS.b0, b) * 1.4);
    h = Math.min(h, lerp(h, bed, ck));
    // temple plaza stays flat
    if (a > TEMPLE.plazaA0 && a < TEMPLE.plazaA1 + 6 && Math.abs(b) < 13.5) h = lerp(h, TEMPLE.y, smooth(14, 12.5, Math.abs(b)));
    return h;
  }
  const grid = { CELL, NA, NB, HG, EG, TG };
  W.grid = grid;
  function sampleGrid(A, a, b) {
    const fi = clamp((a - SLAB.a0) / CELL, 0, NA - 1.001), fj = clamp((b - SLAB.b0) / CELL, 0, NB - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * NA + i;
    return lerp(lerp(A[k], A[k + 1], u), lerp(A[k + NA], A[k + NA + 1], u), v);
  }
  W.terrainAB = (a, b) => sampleGrid(HG, a, b);
  W.excessAB = (a, b) => {
    if (a < SLAB.a0 || a > SLAB.a1 || b < SLAB.b0 || b > SLAB.b1) return 99;
    return sampleGrid(EG, a, b);
  };

  // ---------------------------------------------------------------- queries
  W.bridge = { a0: STREAM.a - STREAM.half - 1.2, a1: STREAM.a + STREAM.half + 1.2, b0: -STREAM.bridgeHalf, b1: STREAM.bridgeHalf };
  W.heightAt = (x, z) => {
    const a = -(x + z) * SQ, b = (x - z) * SQ, br = W.bridge;
    const t = sampleGrid(HG, a, b);
    if (a > br.a0 && a < br.a1 && b > br.b0 - 0.3 && b < br.b1 + 0.3) {
      const arch = STREAM.deck + 0.28 * Math.sin(sat((a - br.a0) / (br.a1 - br.a0)) * Math.PI);
      return Math.max(t, arch);
    }
    return t;
  };
  W.excess = (x, z) => W.excessAB(-(x + z) * SQ, (x - z) * SQ);
  W.corridorContains = (x, z) => W.excess(x, z) <= 0.001;
  W.roadT = (x, z) => sampleGrid(TG, -(x + z) * SQ, (x - z) * SQ);
  /** Point on the road at arc length s (from the very first sample). */
  W.roadAt = (s, out = {}) => {
    const f = clamp(s / STEP, 0, N - 1.001), i = Math.floor(f), u = f - i;
    out.a = lerp(RA[i], RA[i + 1], u); out.b = lerp(RB[i], RB[i + 1], u); out.y = lerp(RH[i], RH[i + 1], u); out.hw = lerp(RW[i], RW[i + 1], u);
    const [x, z] = toW(out.a, out.b); out.x = x; out.z = z; out.s = s; out.t = clamp((s - s0) / (sEnd - s0), 0, 1);
    const [x1, z1] = toW(RA[i + 1], RB[i + 1]), [x0, z0] = toW(RA[i], RB[i]), l = Math.hypot(x1 - x0, z1 - z0) || 1;
    out.tx = (x1 - x0) / l; out.tz = (z1 - z0) / l;            // world tangent (direction of travel)
    out.y = W.heightAt(x, z);
    return out;
  };
  W.roadAtT = (t, out) => W.roadAt(s0 + clamp(t, 0, 1) * (sEnd - s0), out);
  /** First sample whose a ≥ given a (unambiguous outside the switchbacks) → arc length. */
  W.sAtA = (a) => { for (let i = 0; i < N; i++) if (RA[i] >= a) return RS[i]; return sEnd; };
  W.at = (a, lat = 0) => {                       // road point at "a" offset sideways by lat (right +)
    const p = W.roadAt(W.sAtA(a)); const nx = -p.tz, nz = p.tx;   // right-hand normal of travel in world
    // right on screen = +b; check sign so lat>0 goes to +b
    const [ra, rb] = toAB(p.x + nx, p.z + nz), sgn = (rb - p.b) >= 0 ? 1 : -1;
    const x = p.x + nx * lat * sgn, z = p.z + nz * lat * sgn; return { x, z, y: W.heightAt(x, z), s: p.s, tx: p.tx, tz: p.tz };
  };
  W.atS = (s, lat = 0) => {
    const p = W.roadAt(s); const nx = -p.tz, nz = p.tx; const [, rb] = toAB(p.x + nx, p.z + nz), sgn = (rb - p.b) >= 0 ? 1 : -1;
    const x = p.x + nx * lat * sgn, z = p.z + nz * lat * sgn; return { x, z, y: W.heightAt(x, z), s: p.s, tx: p.tx, tz: p.tz };
  };

  attachObstacles(W);

  placeContent(W);
  return W;
}

/**
 * Obstacle index and queries on W (shared by level 1 and the level-2 sandbox): addObstacle, obstaclesNear,
 * insideObstacle, resolveCircle, segmentBlocked, sAt, waypoint, lineOfSight. Needs W.heightAt, W.excess, W.roadT, W.roadAt.
 */
export function attachObstacles(W) {
  // ---------------------------------------------------------------- obstacles + spatial index (4 u cells in world)
  const OCELL = 4, ox0 = -200, oz0 = -200, ONX = 100;
  const ocells = new Map();
  const ckey = (cx, cz) => cz * ONX + cx;
  function indexObstacle(o) {
    const R = o.type === 'circle' ? o.r : Math.hypot(o.hx, o.hz);
    const cx0 = Math.floor((o.x - R - ox0) / OCELL), cx1 = Math.floor((o.x + R - ox0) / OCELL);
    const cz0 = Math.floor((o.z - R - oz0) / OCELL), cz1 = Math.floor((o.z + R - oz0) / OCELL);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) { const k = ckey(cx, cz); let l = ocells.get(k); if (!l) ocells.set(k, (l = [])); l.push(o); }
    o.R = R;
  }
  /**
   * Add a collision shape. Circle: {type:'circle', x, z, r}. Box: {type:'box', x, z, hx, hz, rot}. Common: y0, y1
   * (vertical extent), proj (blocks projectiles, default true), move (blocks movement, default true), kind.
   */
  W.addObstacle = (o) => {
    o.id = W.obstacles.length; if (o.proj === undefined) o.proj = true; if (o.move === undefined) o.move = true;
    if (o.y0 === undefined) o.y0 = W.heightAt(o.x, o.z) - 1; if (o.y1 === undefined) o.y1 = o.y0 + 2;
    if (o.type === 'box') { o.c = Math.cos(o.rot || 0); o.s = Math.sin(o.rot || 0); }
    W.obstacles.push(o); indexObstacle(o); return o;
  };
  const _near = [], _seen = new Set();
  W.obstaclesNear = (x, z, R) => {
    _near.length = 0; _seen.clear();
    const cx0 = Math.floor((x - R - ox0) / OCELL), cx1 = Math.floor((x + R - ox0) / OCELL), cz0 = Math.floor((z - R - oz0) / OCELL), cz1 = Math.floor((z + R - oz0) / OCELL);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) { const l = ocells.get(ckey(cx, cz)); if (l) for (const o of l) if (!_seen.has(o)) { _seen.add(o); _near.push(o); } }
    return _near;
  };
  // closest point of an obstacle footprint to (x, z) → [px, pz, inside]
  function closest(o, x, z) {
    if (o.type === 'circle') { const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz) || 1e-6; return [o.x + dx / d * o.r, o.z + dz / d * o.r, d < o.r, d - o.r]; }
    const dx = x - o.x, dz = z - o.z, lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
    const cx = clamp(lx, -o.hx, o.hx), cz = clamp(lz, -o.hz, o.hz), inside = Math.abs(lx) < o.hx && Math.abs(lz) < o.hz;
    let px = cx, pz = cz, sd;
    if (inside) { const ex = o.hx - Math.abs(lx), ez = o.hz - Math.abs(lz); if (ex < ez) { px = Math.sign(lx) * o.hx; } else { pz = Math.sign(lz) * o.hz; } sd = -Math.min(ex, ez); }
    else sd = Math.hypot(lx - cx, lz - cz);
    return [o.x + px * o.c - pz * o.s, o.z + px * o.s + pz * o.c, inside, sd];
  }
  W.insideObstacle = (x, z, r = 0, y = null, filter = 'move') => {
    for (const o of W.obstaclesNear(x, z, r + 0.5)) {
      if (filter === 'move' && !o.move) continue; if (filter === 'proj' && !o.proj) continue;
      if (y !== null && (y > o.y1 || y < o.y0)) continue;
      const c = closest(o, x, z); if (c[3] < r - 1e-3) return o;
    }
    return null;
  };
  /** Slide a circle out of obstacles and back into the corridor (two relaxation passes). */
  W.resolveCircle = (x, z, r, out = {}, opts = {}) => {
    let hit = null;
    for (let it = 0; it < 3; it++) {
      for (const o of W.obstaclesNear(x, z, r + 0.5)) {
        if (!o.move) continue;
        if (opts.flying && o.y1 < (opts.y || 0)) continue;
        const [px, pz, inside, sd] = closest(o, x, z);
        if (sd >= r) continue;
        let nx = x - px, nz = z - pz, l = Math.hypot(nx, nz);
        if (inside) { nx = -nx; nz = -nz; }
        if (l < 1e-6) { nx = x - o.x; nz = z - o.z; l = Math.hypot(nx, nz) || 1; }
        else l = Math.hypot(nx, nz);
        const push = r - sd; x += nx / l * push; z += nz / l * push; hit = o;
      }
      if (!opts.noCorridor) {
        const e = W.excess(x, z) + r * 0.6;
        if (e > 0) {
          const h = 0.25, gx = W.excess(x + h, z) - W.excess(x - h, z), gz = W.excess(x, z + h) - W.excess(x, z - h), gl = Math.hypot(gx, gz) || 1;
          x -= gx / gl * e; z -= gz / gl * e; hit = hit || 'corridor';
        }
      }
    }
    out.x = x; out.z = z; out.hit = hit; return out;
  };
  /**
   * Swept segment test (projectiles, line of sight). y = height of the segment (absolute); obstacles whose vertical
   * extent does not contain y are ignored. opts.filter 'proj' (default) or 'move'. Returns {o, f, x, z} or null.
   */
  W.segmentBlocked = (x0, z0, x1, z1, r = 0, y = null, opts = {}) => {
    const filter = opts.filter || 'proj', dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    let best = null, bf = 2;
    for (const o of W.obstaclesNear(mx, mz, len / 2 + r + 0.5)) {
      if (filter === 'proj' ? !o.proj : !o.move) continue;
      if (y !== null && (y > o.y1 || y < o.y0)) continue;
      let f = null;
      if (o.type === 'circle') {
        const R = o.r + r, fx = x0 - o.x, fz = z0 - o.z, A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), Cc = fx * fx + fz * fz - R * R;
        if (Cc <= 0) f = 0; else if (A > 1e-9) { const disc = B * B - 4 * A * Cc; if (disc >= 0) { const t = (-B - Math.sqrt(disc)) / (2 * A); if (t >= 0 && t <= 1) f = t; } }
      } else {
        // slab test in the box frame, box inflated by r
        const lx0 = (x0 - o.x) * o.c + (z0 - o.z) * o.s, lz0 = -(x0 - o.x) * o.s + (z0 - o.z) * o.c;
        const ldx = dx * o.c + dz * o.s, ldz = -dx * o.s + dz * o.c, hx = o.hx + r, hz = o.hz + r;
        let t0 = 0, t1 = 1, ok = true;
        for (const [p, d, h] of [[lx0, ldx, hx], [lz0, ldz, hz]]) {
          if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) ok = false; }
          else { let ta = (-h - p) / d, tb = (h - p) / d; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) ok = false; }
        }
        if (ok) f = t0;
      }
      if (f !== null && f < bf) { bf = f; best = o; }
    }
    return best ? { o: best, f: bf, x: x0 + dx * bf, z: z0 + dz * bf } : null;
  };
  /** Arc length of the nearest road point (switchback-safe: the T grid holds the nearest leg). */
  W.sAt = (x, z) => W.road.s0 + W.roadT(x, z) * W.road.length;
  /**
   * Where to walk to reach (tx, tz) from (x, z): the target itself when the straight line is free (no movement
   * obstacle, stays inside the corridor), otherwise a point a few units along the road toward the target's road
   * position (gets chasers round switchback walls and the stream). Returns {x, z, direct}.
   */
  W.waypoint = (x, z, tx, tz, r = 0.4, out = {}) => {
    let free = !W.segmentBlocked(x, z, tx, tz, r * 0.8, null, { filter: 'move' });
    if (free) for (const f of [0.25, 0.5, 0.75]) if (W.excess(x + (tx - x) * f, z + (tz - z) * f) > 0.2) { free = false; break; }
    if (free) { out.x = tx; out.z = tz; out.direct = true; return out; }
    const s0 = W.sAt(x, z), s1 = W.sAt(tx, tz), ds = s1 - s0, p = W.roadAt(s0 + Math.sign(ds || 1) * Math.min(4, Math.abs(ds) + 0.5));
    out.x = p.x; out.z = p.z; out.direct = false; return out;
  };
  /** Line of sight between two points at a given height (for AI). */
  W.lineOfSight = (x0, z0, x1, z1, y = null) => !W.segmentBlocked(x0, z0, x1, z1, 0, y);
}

// =================================================================================================== content placement
// Prop collision shapes: one table, used by both placement (obstacles) and worldmesh.js (draw).
export const PROP_SHAPES = {
  boulder: { type: 'circle', r: 1.0, h: 1.6 }, rockS: { type: 'circle', r: 0.55, h: 0.8 }, crate: { type: 'box', hx: 0.6, hz: 0.6, h: 1.25 },
  crateStack: { type: 'box', hx: 0.8, hz: 0.65, h: 2.1 }, barrel: { type: 'circle', r: 0.5, h: 1.2 }, stump: { type: 'circle', r: 0.55, h: 0.7 },
  pillar: { type: 'circle', r: 0.75, h: 3.2 }, pillarBroken: { type: 'circle', r: 0.75, h: 1.7 }, wallLow: { type: 'box', hx: 1.6, hz: 0.4, h: 1.3 },
  pine: { type: 'circle', r: 0.55, h: 6 }, birch: { type: 'circle', r: 0.4, h: 5 }, milestone: { type: 'circle', r: 0.32, h: 0.9 },
  shrine: { type: 'box', hx: 0.8, hz: 0.6, h: 2.2 }, lantern: { type: 'circle', r: 0.4, h: 2.2 },
  brazier: { type: 'circle', r: 0.5, h: 1.3 }, statue: { type: 'box', hx: 0.75, hz: 0.75, h: 3.2 }, planter: { type: 'box', hx: 1.1, hz: 0.6, h: 0.9 }, fencePost: null, flower: null, tuft: null, bush: null,
};

function placeContent(W) {
  const rng = W.rng, r = (a, b) => a + (b - a) * rng();
  /** Place a prop at world (x, z); `shape` overrides the table entry; returns the prop. */
  const put = (type, x, z, o = {}) => {
    const y = o.y !== undefined ? o.y : W.heightAt(x, z);
    const p = Object.assign({ type, x, z, y, rot: o.rot !== undefined ? o.rot : r(0, Math.PI * 2), s: o.s || 1, seed: Math.floor(rng() * 1e6) }, o);
    p.y = y; W.props.push(p);
    const sh = o.shape !== undefined ? o.shape : PROP_SHAPES[type];
    if (sh) {
      const s = p.s;
      const ob = sh.type === 'circle' ? { type: 'circle', x, z, r: sh.r * s } : { type: 'box', x, z, hx: sh.hx * s, hz: sh.hz * s, rot: p.rot };
      ob.y0 = y - 0.5; ob.y1 = y + sh.h * s; ob.kind = type; ob.proj = sh.proj !== false; ob.move = true; p.obstacle = W.addObstacle(ob);
    }
    return p;
  };
  W.put = put;
  const placeAB = (type, a, b, o) => { const [x, z] = toW(a, b); return put(type, x, z, o); };
  const clearOfRoad = (x, z, min) => W.excess(x, z) > min;    // excess = distance outside the corridor
  const freeSpot = (x, z, rad) => !W.insideObstacle(x, z, rad, null, 'move');

  // ---------------------------------------------------------------- stream: water blocks movement, not projectiles
  {
    const br = W.bridge, a0 = STREAM.a - STREAM.half, a1 = STREAM.a + STREAM.half;
    for (const [b0, b1] of [[SLAB.b0 - 4, br.b0 - 0.05], [br.b1 + 0.05, SLAB.b1 + 4]]) {
      const [x, z] = toW((a0 + a1) / 2, (b0 + b1) / 2);
      W.addObstacle({ type: 'box', x, z, hx: (b1 - b0) / 2, hz: (a1 - a0) / 2 + 0.2, rot: -Math.PI / 4, y0: -3, y1: -0.2, proj: false, kind: 'water' });
    }
    // bridge rails: block movement only (thin)
    for (const b of [br.b0 - 0.08, br.b1 + 0.08]) {
      const [x, z] = toW((br.a0 + br.a1) / 2, b);
      W.addObstacle({ type: 'box', x, z, hx: 0.1, hz: (br.a1 - br.a0) / 2 - 0.4, rot: -Math.PI / 4, y0: -1, y1: 1.1, proj: false, kind: 'rail' });
    }
  }

  // ---------------------------------------------------------------- checkpoints (shrines) and goal
  const cpA = [3, 51, 113, 165];
  cpA.forEach((a, i) => {
    const q = W.at(a, i === 0 ? 4.4 : 3.9);
    const sh = put('shrine', q.x, q.z, { rot: Math.atan2(-q.tz, -q.tx), lit: i === 0 });   // front (+z) faces the road
    const sp = W.at(a, 0);
    W.checkpoints.push({ i, x: q.x, z: q.z, y: q.y, spawnX: sp.x, spawnZ: sp.z, lit: i === 0, prop: sh, s: sp.s });
  });
  {
    const g = W.at(TEMPLE.gateA, 0);
    W.goal = { x: g.x, z: g.z, y: g.y, s: g.s, t: W.roadT(g.x, g.z), halfWidth: 3.2, tx: g.tx, tz: g.tz };
    const c = W.at(TEMPLE.arenaA, 0);
    W.arena = { x: c.x, z: c.z, y: c.y, r: 11 };
    // boss room (user notes 2026-11-27): the plaza between two gate lines across the road (a 169 and 202; the corridor
    // closes the sides); bossroom.js raises stone slabs on both lines when the hero is 1 u inside. The gate boxes stay
    // off (move/proj false) until then, so layout checks and placement never see them.
    const room = W.arena.room = { a0: 169, a1: 202, b0: -13, b1: 13, style: 'stone', gates: [] };
    for (const [a, side] of [[room.a0, 'in'], [room.a1, 'out']]) {
      const q = W.at(a, 0), hw = (W.road.RW[Math.round(q.s / 0.5)] || 7) + 1.6;
      room.gates.push({ a, b0: -hw, b1: hw, side, y: q.y, o: W.addObstacle({ type: 'box', x: q.x, z: q.z, hx: hw, hz: 0.35, rot: -Math.PI / 4, y0: q.y - 1, y1: q.y + 4.5, kind: 'bossGate', move: false, proj: false }) });
    }
  }

  // ---------------------------------------------------------------- landmarks: gate, tower, switchback walls, temple
  W.landmarks = [];
  { const g = W.at(-5, 0); W.landmarks.push({ type: 'valleyGate', x: g.x, z: g.z, y: g.y, rot: Math.atan2(g.tx, g.tz) });
    for (const s of [-1, 1]) { const p = W.at(-5, s * 3.6); W.addObstacle({ type: 'circle', x: p.x, z: p.z, r: 0.75, y0: p.y - 1, y1: p.y + 4, kind: 'gatePost' }); } }
  {
    const [x, z] = toW(TOWER.a, TOWER.b), y = W.heightAt(x, z);
    W.landmarks.push({ type: 'tower', x, z, y, rot: Math.PI / 4 });
    W.addObstacle({ type: 'box', x, z, hx: 2.3, hz: 2.3, rot: -Math.PI / 4, y0: y - 1, y1: y + 7, kind: 'tower' });
    // ruined walls on both verges by the tower (fire vents sit in these, traps.js)
    for (const [a0, a1, side] of [[122, 128.5, -1], [122.5, 128, 1]]) {
      for (let a = a0; a < a1; a += 2.2) {
        const q = W.at(a + 1.1, side * 5.7);
        if (W.excess(q.x, q.z) < 0.35) continue;                                          // walls line the corridor, never inside it
        put('wallLow', q.x, q.z, { rot: Math.atan2(q.tz, q.tx), s: 1, ruin: rng() });   // box x axis along the road
      }
    }
  }
  for (const w of SWITCH.walls) {
    const [x, z] = toW(w.a, (w.b0 + w.b1) / 2), len = w.b1 - w.b0;
    W.landmarks.push({ type: 'terraceWall', x, z, a: w.a, b0: w.b0, b1: w.b1, y0: w.y0 - 2.4, y1: w.y1 + 0.5 });
    W.addObstacle({ type: 'box', x, z, hx: len / 2, hz: 0.45, rot: -Math.PI / 4, y0: w.y0 - 3, y1: w.y1 + 0.5, kind: 'terraceWall' });
  }
  {
    const g = W.goal; W.landmarks.push({ type: 'templeGate', x: g.x, z: g.z, y: g.y, rot: Math.atan2(g.tx, g.tz) });
    for (const s of [-1, 1]) { const p = W.at(TEMPLE.gateA, s * 3.4); W.addObstacle({ type: 'box', x: p.x, z: p.z, hx: 0.7, hz: 0.7, rot: -Math.PI / 4, y0: p.y - 1, y1: p.y + 5, kind: 'gatePillar' }); }
    const [hx, hz] = toW(216.5, 0); W.landmarks.push({ type: 'temple', x: hx, z: hz, y: TEMPLE.y, rot: Math.PI / 4 });
    W.addObstacle({ type: 'box', x: hx, z: hz, hx: 8, hz: 3.4, rot: -Math.PI / 4, y0: 0, y1: 14, kind: 'temple' });
    // arena pillars (boss boulders are blocked by these), lanterns round the plaza
    for (let k = 0; k < 6; k++) {
      const ang = k / 6 * Math.PI * 2 + 0.5, rad = k % 2 ? 7.2 : 8.4;
      const [x, z] = toW(TEMPLE.arenaA + Math.cos(ang) * rad, Math.sin(ang) * rad);
      put(k % 3 === 0 ? 'pillarBroken' : 'pillar', x, z, { rot: rng() * 6 });
    }
    for (const a of [171, 181, 191, 200]) for (const s of [-1, 1]) {
      const [x, z] = toW(a, s * 11.6); const L = put('lantern', x, z, { rot: 0 });
      W.lights.push({ x, y: L.y + 1.75, z, color: 0xffb060, intensity: 7, range: 9, flicker: 1, kind: 'lantern' });
    }
    for (const s of [-1, 1]) {
      for (const a of [175.5, 196.5]) { const [x, z] = toW(a, s * 9.6), pr = put('brazier', x, z, { rot: 0 }); W.lights.push({ x, y: pr.y + 1.5, z, color: 0xff9a48, intensity: 6, range: 9, flicker: 1, kind: 'brazier' }); }
      { const [x, z] = toW(170.5, s * 6.8); put('planter', x, z, { rot: Math.PI / 4 }); }
      { const [x, z] = toW(200.2, s * 6.6); put('statue', x, z, { rot: Math.PI / 4 + (s < 0 ? 0 : Math.PI) }); }
    }
    { const c = W.at(TEMPLE.arenaA + 1.5, 0); W.lights.push({ x: c.x, y: c.y + 7, z: c.z, color: 0xffd2a0, intensity: 14, range: 22, flicker: 0, kind: 'arenaFill' }); }
    for (const s of [-1, 1]) { const p = W.at(TEMPLE.gateA - 0.6, s * 2.9); W.lights.push({ x: p.x, y: p.y + 3.9, z: p.z, color: 0xffb060, intensity: 9, range: 10, flicker: 1, kind: 'gateLantern' }); }
    // round 3: the yard between the gate and the hall sat in the hall's shadow, near-black from the goal view: a warm
    // bounce fill there (no prop) and the two porch lanterns of the hall (drawn in worldmesh.js)
    { const [x, z] = toW(TEMPLE.gateA + 3.5, 3); W.lights.push({ x, y: TEMPLE.y + 2.8, z, color: 0xffc890, intensity: 12, range: 15, flicker: 0, kind: 'gateFill' }); }
    for (const s of [-1, 1]) { const [x, z] = toW(216.5 - 3.7, s * 3.3); W.lights.push({ x, y: TEMPLE.y + 3.45, z, color: 0xffb060, intensity: 7, range: 9, flicker: 1, kind: 'porchLantern' }); }
    // a broken tree line just outside the right edge of the plaza (no collision, outside the corridor): the strip of
    // open grass there was the one bright unshadowed band in the boss and goal views
    { const tr = mulberry32(4242);
      for (const a of [171.5, 176, 180.5, 185.5, 189, 194.5, 198, 203.5, 208, 211.5, 215, 218.5]) {   // last three break the hall's box shadow edge
        const b = 13.6 + tr() * 2.2, [x, z] = toW(a + (tr() - 0.5) * 1.5, b);
        W.props.push({ type: tr() < 0.6 ? 'birch' : 'pine', x, z, y: W.heightAt(x, z), rot: tr() * 6.28, s: 0.75 + tr() * 0.35, seed: Math.floor(tr() * 1e6) });
      } }
  }
  for (const c of W.checkpoints) W.lights.push({ x: c.x, y: c.y + 1.4, z: c.z, color: 0xffc070, intensity: c.lit ? 6 : 0, range: 7, flicker: 1, kind: 'shrine', cp: c.i });

  // ---------------------------------------------------------------- encounters (data; monsters.js spawns them)
  // mix: suggested monster kinds and counts; ranged encounters get cover 4–6 u from the centre on the approach side.
  const ENC = [
    { a: 20, mix: [['slime', 3]], section: 1 },
    { a: 34, mix: [['slime', 2], ['goblin', 2]], section: 1 },
    { a: 45, mix: [['goblin', 2], ['archer', 1]], section: 1 },
    { a: 77, mix: [['bat', 3], ['slime', 1, { big: true }]], section: 2 },
    { a: 92, mix: [['archer', 2], ['goblin', 2]], section: 2 },
    { a: 104, mix: [['imp', 1], ['goblin', 2], ['bat', 2]], section: 2 },
    { a: 118, mix: [['archer', 2], ['imp', 1], ['goblin', 1]], section: 3 },
    { s: 'leg2', mix: [['wisp', 1], ['bat', 2]], section: 3 },
    { a: 158, mix: [['goblin', 3], ['archer', 1], ['wisp', 1]], section: 3 },
    { a: TEMPLE.arenaA, mix: [['golem', 1]], section: 4, boss: true },
  ];
  const leg2S = (() => { const RA = W.road.RA, RB = W.road.RB; for (let i = 0; i < W.road.N; i++) if (RA[i] > 141.5 && Math.abs(RB[i]) < 0.6) return W.road.RS[i]; return 0; })();
  const RANGED = new Set(['archer', 'imp', 'wisp', 'golem']);
  ENC.forEach((e, idx) => {
    const p = e.s === 'leg2' ? W.atS(leg2S) : W.at(e.a, 0);
    const enc = { id: idx, x: p.x, z: p.z, y: p.y, s: p.s, t: W.roadT(p.x, p.z), r: e.boss ? 13 : 12, mix: e.mix, section: e.section, boss: !!e.boss, done: false, cover: [] };
    enc.ranged = e.mix.some((m) => RANGED.has(m[0]));
    if (enc.ranged && !e.boss) {
      // cover on the approach side, 4–6 u from the centre, inside the corridor
      const back = W.atS(Math.max(0, p.s - 5.2)), kinds = ['crateStack', 'boulder', 'wallLow', 'crate', 'pillarBroken'];
      for (const [ds, lat] of [[-5.2, -1.9], [-4.6, 2.2], [-0.5, 4.4]]) {
        const q = W.atS(p.s + ds, 0), hwHere = W.road.RW[Math.round(q.s / 0.5)] || 5;
        const L = clamp(lat, -(hwHere - 1.3), hwHere - 1.3), c = W.atS(p.s + ds, L);
        if (!freeSpot(c.x, c.z, 1.2)) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < 4.05 || d > 5.95) continue;   // brief: cover 4–6 u away
        const kind = kinds[(idx + enc.cover.length) % kinds.length];
        const pr = put(kind, c.x, c.z, { rot: kind === 'wallLow' || kind === 'crateStack' ? Math.atan2(back.tx, -back.tz) : rng() * 6.28, cover: true });   // walls across the road
        enc.cover.push(pr.obstacle.id);
      }
    }
    W.encounters.push(enc);
  });

  // ---------------------------------------------------------------- trap slots (data; traps.js builds them)
  // spikes: plates on the road; fire: vents in the tower verge walls jetting across; log: pendulum frame over the
  // road; boulders: released from the top of the switchbacks and rolling down the legs.
  for (const [a, lat] of [[40, -1.2], [40, 1.4], [97, 0], [97, 2.4], [97, -2.4]]) { const q = W.at(a, lat); W.trapSlots.push({ kind: 'spikes', x: q.x, z: q.z, y: q.y, w: 2, d: 2, rot: Math.atan2(q.tx, q.tz), rattle: 0.6, up: 0.8, period: 2.8, phase: a * 0.13, damage: 12 }); }
  for (const [a, side] of [[125, -1], [127.5, 1], [129.5, -1]]) {
    const q = W.at(a, side * 5.2), tgt = W.at(a, -side * 4.8);
    W.trapSlots.push({ kind: 'fire', x: q.x, z: q.z, y: q.y + 0.6, dirX: (tgt.x - q.x) / Math.hypot(tgt.x - q.x, tgt.z - q.z), dirZ: (tgt.z - q.z) / Math.hypot(tgt.x - q.x, tgt.z - q.z), length: 9.5, every: 3, burn: 1.2, phase: (a % 3) * 0.9, damage: 15 });
  }
  { const q = W.at(84, 0); W.trapSlots.push({ kind: 'log', x: q.x, z: q.z, y: q.y, axisX: q.tx, axisZ: q.tz, span: 7, height: 4.2, period: 2.4, amp: 1.05, damage: 10, knock: 7 }); }
  {
    // boulder path: from the top of leg 3 down legs 3, 2, 1 (arc length decreasing)
    const top = W.sAtA(151) + 3, path = [];
    const bottom = (() => { const RA = W.road.RA; for (let i = 0; i < W.road.N; i++) if (RA[i] >= 133) return W.road.RS[i]; return 0; })();
    for (let s = top; s >= bottom; s -= 2) { const q = W.atS(s, 0); path.push([q.x, q.y, q.z]); }
    W.trapSlots.push({ kind: 'boulders', path, every: 4, speed: 7, radius: 0.9, damage: 20, warn: 1.0 });
  }

  // ---------------------------------------------------------------- verge and corridor-edge dressing
  const { N, RS } = W.road;
  for (let i = 0; i < N; i += 3) {
    const s = RS[i], p = W.atS(s, 0), a = toAB(p.x, p.z)[0];
    if (a < SLAB.a0 + 2 || a > SLAB.a1 - 2) continue;
    const wood = a > 66 && a < 112, meadow = a < 54, inSw = a > SWITCH.a0 && a < SWITCH.a1, plaza = a > TEMPLE.plazaA0 - 2;
    const hw = W.road.RW[i];
    for (const side of [-1, 1]) {
      // trees: tree belts right of the road, sparse pines on the cliff ledges left
      const nT = wood ? 2 : (inSw || plaza ? 0 : (side > 0 ? 1 : 0));
      for (let k = 0; k < nT; k++) {
        if (rng() > (wood ? 0.8 : 0.5)) continue;
        const lat = side * (hw + r(1.2, side > 0 ? 9 : 4)), q = W.atS(s + r(-1, 1), lat);
        if (!clearOfRoad(q.x, q.z, 0.9) || Math.abs(toAB(q.x, q.z)[0] - STREAM.a) < STREAM.half + 1.5) continue;
        const ab = toAB(q.x, q.z); if (ab[1] < SLAB.b0 + 1 || ab[1] > SLAB.b1 - 1) continue;
        if (!freeSpot(q.x, q.z, 1.2)) continue;
        const kind = wood ? (rng() < 0.8 ? 'pine' : 'birch') : (rng() < 0.55 ? 'birch' : 'pine');
        put(kind, q.x, q.z, { s: r(0.8, 1.25) });
      }
      // bushes, rocks and tufts just outside the corridor edge: the edge reads as a real boundary
      if (rng() < 0.55) { const q = W.atS(s + r(-1, 1), side * (hw + r(0.3, 1.6))); if (clearOfRoad(q.x, q.z, 0.1) && freeSpot(q.x, q.z, 0.6)) put(rng() < 0.6 ? 'bush' : 'rockS', q.x, q.z, { s: r(0.7, 1.3) }); }
    }
    // milestones every ~25 u
    if (i % 50 === 0 && !inSw && !plaza && a > 4) { const q = W.atS(s, 3.3); if (freeSpot(q.x, q.z, 0.6)) put('milestone', q.x, q.z, { rot: Math.atan2(q.tx, q.tz) }); }
  }
  // fences: straight runs along the meadow field edge (parallel to the valley, not to the wiggling road), with gaps
  { let run = 0;
    for (const [fa0, fa1, fb] of [[9, 21, 11.4], [24, 37, 11.8], [41, 51, 11.2]]) {
      run++;
      for (let a = fa0; a <= fa1 + 1e-6; a += 2) {
        const [x, z] = toW(a, fb + (vnoise(a * 0.3, run, 19) - 0.5) * 0.25);
        if (W.excess(x, z) < 0.4 || !freeSpot(x, z, 0.35)) continue;
        W.props.push({ type: 'fencePost', x, z, y: W.heightAt(x, z), rot: Math.PI / 4, seed: Math.floor(a * 10), run });
      }
    }
  }
  // pines and rocks on the far cliff tops (outside the corridor, blurred by the tilt-shift): depth beyond the walls
  for (let k = 0; k < 260; k++) {
    const a = r(SLAB.a0 + 2, SLAB.a1 - 2), b = r(SLAB.b0 + 1, SLAB.b1 - 1), [x, z] = toW(a, b);
    if (W.excess(x, z) < 6 || Math.abs(a - STREAM.a) < STREAM.half + 2) continue;
    const n = {}; W.nearestAB(a, b, n); if (W.terrainAB(a, b) - n.h < 3) continue;
    if (!freeSpot(x, z, 1.5)) continue;
    if (rng() < 0.75) put('pine', x, z, { s: r(0.8, 1.3), shape: null }); else put('boulder', x, z, { s: r(0.8, 1.6), shape: null });
  }
  // boulders in the pine wood and meadow (inside the corridor, but not on the road)
  for (let k = 0; k < 26; k++) {
    const a = r(8, 112); if (Math.abs(a - STREAM.a) < 8) continue;
    const q = W.at(a, (rng() < 0.5 ? -1 : 1) * r(3.6, 6.5));
    if (W.excess(q.x, q.z) > -1.2 || !freeSpot(q.x, q.z, 1.6)) continue;
    if (W.encounters.some((e) => Math.hypot(e.x - q.x, e.z - q.z) < 3)) continue;
    put(a > 66 ? (rng() < 0.6 ? 'boulder' : 'stump') : (rng() < 0.5 ? 'boulder' : 'barrel'), q.x, q.z, { s: r(0.75, 1.15) });
  }
  // flowers and grass tufts everywhere on the grass (no collision, sway)
  for (let k = 0; k < 2600; k++) {
    const a = r(SLAB.a0 + 1, SLAB.a1 - 1), b = r(SLAB.b0 + 0.5, SLAB.b1 - 0.5), [x, z] = toW(a, b);
    if (Math.abs(a - STREAM.a) < STREAM.half + 0.6) continue;
    const n = {}; W.nearestAB(a, b, n);
    if (n.d < 2.9) continue;                                       // not on the road surface
    if (a > TEMPLE.plazaA0 && a < TEMPLE.plazaA1 + 6 && Math.abs(b) < 13) continue;
    const cliff = W.terrainAB(a, b) - n.h > 2.2; if (cliff && rng() < 0.85) continue;
    const flower = rng() < 0.3 && a < 120;
    W.props.push({ type: flower ? 'flower' : 'tuft', x, z, y: W.heightAt(x, z), rot: r(0, 6.28), s: r(0.7, 1.3), seed: k, hue: Math.floor(rng() * 5) });
  }

  // ---------------------------------------------------------------- named views (?view=) and checks
  const V = (s, lat = 0) => W.atS(s, lat);
  W.views = {
    start: V(W.sAtA(8)), bridge: V(W.sAtA(STREAM.a - 5)), tower: V(W.sAtA(117)), boss: { ...V(W.sAtA(TEMPLE.arenaA - 6)) }, goal: V(W.sAtA(TEMPLE.gateA - 7)),
  };
}
