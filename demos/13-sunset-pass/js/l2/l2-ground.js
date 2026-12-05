// Level 2 ground: the land island (night moss with mottling, dark earthy rims), its stone-and-earth sides down to the
// water, pale stepping stones, and the masks the plant scatter reads (plume arcs round the clearing, rims, clover drifts).
// Observed in the meadow reference (SCENE-BRIEF L2.2): blue-teal moss, darker mottling, bright sprouts in loose drifts,
// dark earthy rims with tiny flowers, pale flat stones; white plume bands curve round a clearing.
import { Soup, L, fbm, vnoise, mixC, mulC } from '../soup.js';
import { clamp, smooth, TAU } from '../state.js';
import { L2L } from './l2-texels.js';
import { LAY, P2, toW, toAB, rngOf } from './l2-common.js';
import { hedge } from './l2-trees.js';

const M = LAY.meadow;
// Plume bands: arcs round the clearing centre (angle in the (b, a) plane, 0 = right of screen, 90° = up the screen).
export const ARCS = [
  { r: 4.3, t0: 100, t1: 218, w: 1.7 },     // left, from the upper left down to the lower left
  { r: 4.7, t0: 236, t1: 318, w: 1.6 },     // front
  { r: 4.8, t0: -12, t1: 74, w: 1.8 },      // right, rising to the top entrance
  { r: 7.2, t0: 128, t1: 196, w: 1.0 },     // an outer echo band on the left (bands nest, as in the reference)
];
export const GOLD = { a: M.a + 6.3 * Math.sin(0.5), b: M.b + 6.3 * Math.cos(0.5), r: 2.4 };   // golden grass patch
const arcPt = (r, deg) => { const t = deg * Math.PI / 180; return [M.a + r * Math.sin(t), M.b + r * Math.cos(t)]; };
export { arcPt };

/** Distance (in u) from (a, b) to the centre line of plume arc k, and the angle position inside it (0..1, or -1). */
export function arcDist(k, a, b) {
  const A = ARCS[k], da = a - M.a, db = b - M.b, r = Math.hypot(da, db);
  let deg = Math.atan2(da, db) * 180 / Math.PI; while (deg < A.t0) deg += 360; while (deg > A.t0 + 360) deg -= 360;
  const u = (deg - A.t0) / (A.t1 - A.t0);
  return { d: Math.abs(r - A.r), u: u <= 1 ? u : -1 };
}
/** 0..1: how strongly (a, b) belongs to a plume band (soft ends, wobbling width). */
export function plumeK(a, b) {
  let k = 0;
  for (let i = 0; i < ARCS.length; i++) {
    const { d, u } = arcDist(i, a, b); if (u < 0) continue;
    const ends = smooth(0, 0.12, u) * smooth(1, 0.88, u), w = ARCS[i].w * (0.75 + 0.5 * vnoise(u * 9 + i * 7, 3, 301));
    k = Math.max(k, smooth(w, w * 0.45, d) * ends);
  }
  return k;
}
/** Dark earthy rim: a ring outside the plume bands and round the bush clusters, broken by noise. */
export function rimK(a, b) {
  const r = Math.hypot(a - M.a, b - M.b), ring = smooth(5.0, 5.8, r) * smooth(8.6, 7.6, r);
  const n = fbm(a * 0.35, b * 0.35, 311);
  return clamp(ring * smooth(0.38, 0.55, n + 0.1), 0, 1);
}
/** Clover drifts: loose patches everywhere on the moss, denser in the clearing. */
export function cloverK(a, b) {
  const n = fbm(a * 0.24 + 4, b * 0.24, 321), r = Math.hypot(a - M.a, b - M.b);
  return smooth(0.47, 0.64, n + (r < M.r ? 0.1 : 0));
}
export const inClearing = (a, b) => Math.hypot(a - M.a, b - M.b) < M.r;

/** Shore line (back edge of the land) wobbles; never in front of the stairs foot. */
export function shoreA(b) {
  const w = LAY.land.a1 + (vnoise(b * 0.35, 1, 331) - 0.5) * 1.4 + (vnoise(b * 1.3, 2, 333) - 0.5) * 0.4;
  return b > LAY.stairs.b0 - 0.6 && b < LAY.stairs.b1 + 0.6 ? Math.max(w, LAY.stairs.a0 + 0.3) : w;
}

// Stepping stones: from the top entrance of the clearing through its middle to the front, then toward the spawn.
export const STONES = (() => {
  const out = [], rng = rngOf(341);
  const path = [arcPt(6.4, 88), arcPt(5.2, 86), arcPt(4.0, 82), arcPt(2.7, 70), arcPt(1.4, 40), [M.a - 0.6, M.b + 0.9], arcPt(1.6, 290), arcPt(3.0, 300), arcPt(4.3, 334), arcPt(5.6, 340), arcPt(6.8, 347)];
  for (const [a, b] of path) out.push({ a: a + (rng() - 0.5) * 0.25, b: b + (rng() - 0.5) * 0.25, r: 0.32 + rng() * 0.16, rot: rng() * TAU, seed: rng() * 100 });
  return out;
})();
export const CHEST = { a: M.a + 0.4, b: M.b - 1.6 };

/**
 * Night moss colour at road point (a, b), without the meadow masks (usable on any level-2 ground): macro patches of
 * blue-green and greener moss, darker mottled blotches, a fine per-vertex grain. `under` (0..1) darkens toward the
 * dark green used under plants; `rim` (0..1) mixes in the earthy brown rim. Returns linear [r, g, b].
 */
export function mossColAt(a, b, under = 0, rim = 0) {
  const mac = fbm(a * 0.07 + 9, b * 0.07, 351), mid = fbm(a * 0.21 + 3, b * 0.21, 357), mot = fbm(a * 0.55, b * 0.55, 353), fine = vnoise(a * 2.2, b * 2.2, 355);
  let c = mixC(P2.mossB, P2.mossA, smooth(0.3, 0.62, mac));
  c = mixC(c, P2.mossC, smooth(0.58, 0.74, mac) * 0.7);                    // greener macro patches
  c = mixC(c, P2.mossF, smooth(0.62, 0.78, mid) * 0.45);                   // cooler, bluer light patches (moonlit cushions)
  c = mixC(c, P2.mossD, smooth(0.48, 0.66, mot) * 0.8);                    // dark mottled blotches
  c = mixC(c, P2.mossE, smooth(0.6, 0.4, mid) * 0.35);                     // dark-green hollows
  c = mulC(c, 0.86 + 0.26 * fine);
  if (under > 0) c = mixC(c, mulC(P2.mossE, 0.7), clamp(under, 0, 1) * 0.75);
  if (rim > 0) c = mixC(c, mixC(P2.rim, P2.rimD, fine), clamp(rim, 0, 1) * 0.9);
  return c;
}

function groundCol(a, b) {
  const r = Math.hypot(a - M.a, b - M.b), pk = plumeK(a, b);
  // under the plume bands and round them the ground goes dark green (shade, roots); the clearing keeps its open moss
  const under = Math.max(pk * 0.85, smooth(0.0, 0.5, pk) * 0.5, smooth(M.r + 2.5, M.r + 5.5, r) * 0.25 * smooth(0.5, 0.3, fbm(a * 0.3, b * 0.3, 359)));
  let c = mossColAt(a, b, under, rimK(a, b));
  if (r < M.r + 0.4) c = mixC(c, P2.mossF, smooth(M.r + 0.4, M.r - 1.5, r) * 0.18);   // the open clearing catches more moonlight
  if (Math.abs(b) < 30) c = mixC(c, mulC(P2.mossD, 0.85), smooth(1.5, 0.2, shoreA(b) - a) * 0.6);   // damp, darker shore
  return c;
}

/**
 * Sprouts in clustered drifts (not uniform noise): drift centres where a low-frequency mask is high, each a clump of
 * 5–16 sprouts with a Gaussian falloff, a few loners between. o: { a0, a1, b0, b1, n (max sprouts), seed, accept(a, b)
 * → bool, y(a, b) → height (default 0), kind ('clover'), density(a, b) → 0..1 (default the clover drift mask) }.
 * Queues through plantFn(kind, x, y, z, ry, s). Returns the number placed.
 */
export function sproutDrifts(plantFn, o) {
  const rng = rngOf(o.seed || 389), kind = o.kind || 'clover', dens = o.density || cloverK, acc = o.accept || (() => true), yAt = o.y || (() => 0);
  const area = (o.a1 - o.a0) * (o.b1 - o.b0), nC = Math.round(area * 0.3), max = o.n || 2600;
  let placed = 0;
  for (let k = 0; k < nC * 4 && placed < max; k++) {
    const ca = o.a0 + rng() * (o.a1 - o.a0), cb = o.b0 + rng() * (o.b1 - o.b0), d = dens(ca, cb);
    if (rng() > d * d) continue;
    const m = 6 + Math.floor(rng() * 14 * d), sp = 0.25 + rng() * 0.45;
    for (let j = 0; j < m && placed < max; j++) {
      const ang = rng() * TAU, rr = sp * Math.sqrt(-2 * Math.log(1 - rng() * 0.95)) * 0.6, a = ca + Math.cos(ang) * rr, b = cb + Math.sin(ang) * rr;
      if (!acc(a, b)) continue;
      const [x, z] = toW(a, b); plantFn(kind, x, yAt(a, b), z, rng() * TAU, (0.75 + 0.55 * rng()) * (1 - 0.25 * rr / (sp + 0.01))); placed++;
    }
  }
  for (let k = 0; k < max * 0.06; k++) {                                     // sparse loners between the drifts
    const a = o.a0 + rng() * (o.a1 - o.a0), b = o.b0 + rng() * (o.b1 - o.b0);
    if (!acc(a, b) || rng() < 0.5) continue;
    const [x, z] = toW(a, b); plantFn(kind, x, yAt(a, b), z, rng() * TAU, 0.6 + 0.4 * rng()); placed++;
  }
  return placed;
}

// ------------------------------------------------------------------------------------------------ verges (tight traps)
// Both take a polyline in road space [[a, b], ...] and return obstacle shapes ({type:'box'|'circle', x, z, ...,
// y0, y1, kind}); with o.W set they are also added through W.addObstacle. Light from above: moss caps on the tops.
const _segs = (pts) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], len = Math.hypot(a1 - a0, b1 - b0); if (len > 1e-4) out.push({ a0, b0, a1, b1, len, ta: (a1 - a0) / len, tb: (b1 - b0) / len }); } return out; };
const _boxOb = (sg, w, y0, y1, kind) => {
  const [x0, z0] = toW(sg.a0, sg.b0), [x1, z1] = toW(sg.a1, sg.b1);
  return { type: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: sg.len / 2, hz: w / 2, rot: Math.atan2(z1 - z0, x1 - x0), y0, y1, kind };
};

/**
 * Dry-stone wall along a polyline: 2–3 courses of rough flattened stones, a mossy cap of lumpy stones on top, darker
 * stones and earth at the foot. o: { w (1.0), h (1.2), y0 (0, or a function (a, b) → ground height), seed, W,
 * moss (0..1, default 1: 0 = bare stone caps, no moss) }.
 */
export function rockWall(S, pts, o = {}) {
  const w = o.w || 1.0, h = o.h || 1.2, rng = rngOf(o.seed || 811), yA = typeof o.y0 === 'function' ? o.y0 : () => o.y0 || 0, obs = [];
  const mk = o.moss === undefined ? 1 : o.moss;                             // r2-B: { moss: 0 } = bare stone (no moss caps)
  const rows = Math.max(2, Math.round(h / 0.38));
  for (const sg of _segs(pts)) {
    const nb = -sg.tb, na = sg.ta;                                          // across the wall (unit, road space)
    for (let r = 0; r < rows; r++) {
      const rh = h / rows, y = r * rh, step = 0.55 + rng() * 0.15;
      for (let t = (r & 1) * step * 0.5; t < sg.len + 0.01; t += step * (0.85 + rng() * 0.3)) {
        const a = sg.a0 + sg.ta * t, b = sg.b0 + sg.tb * t, gy = yA(a, b), [x, z] = toW(a + nb * (rng() - 0.5) * 0.08, b + na * (rng() - 0.5) * 0.08);
        const f = (r + 0.5) / rows, col = mixC(mixC(P2.rockWD, P2.rockW, 0.55 + f * 0.45 + (rng() - 0.5) * 0.3), P2.rockWL, rng() < 0.2 ? 0.5 : 0.1);
        S.rock(rh * 1.05, x, gy + y + rh * 0.5, z, col, { d: 1, sq: 0.62, l: L.rock, rough: 0.9, jit: 0.05,
          c2: r === rows - 1 && mk > 0 ? [...P2.mossTop, (v) => smooth(0.05, rh * 0.5, v.y) * mk] : undefined });
        // a wider wall gets a second, flatter stone behind each front stone
        if (w > 0.6) { const [x2, z2] = toW(a - nb * w * 0.35, b - na * w * 0.35); S.rock(rh * 0.75, x2, gy + y + rh * 0.45, z2, mulC(col, 0.85), { d: 0, sq: 0.6, l: L.rock, jit: 0.05 }); }
      }
    }
    // mossy cap: a lumpy row of moss-topped stones and a few tufts of moss hanging over the front edge
    for (let t = 0; t < sg.len + 0.01; t += 0.5 + rng() * 0.2) {
      const a = sg.a0 + sg.ta * t, b = sg.b0 + sg.tb * t, gy = yA(a, b), [x, z] = toW(a, b), r = 0.26 + rng() * 0.1;
      const mc = mixC(P2.mossTop, P2.leafyL, 0.25 * rng());
      S.ico(r, x, gy + h + r * 0.15, z, mk > 0 ? mixC(P2.rockWD, P2.rockW, 0.6) : mixC(P2.rockW, P2.rockWL, 0.3 * rng()), { d: 1, sc: [1.25, 0.5, 1.1], l: mk > 0 ? L2L.moss : L.rock, rough: 0.95, jit: 0.06,
        c2: mk > 0 ? [...mc, (v) => smooth(-0.05 * r, 0.35 * r, v.y) * mk] : undefined });
    }
    // foot: dark earth band
    for (let t = 0; t < sg.len + 0.01; t += 0.7) { const a = sg.a0 + sg.ta * t, b = sg.b0 + sg.tb * t, [x, z] = toW(a, b); S.cyl(w * 0.62, 0.05, x, yA(a, b) + 0.02, z, P2.rimD, { n: 6, l: L.dirt, jit: 0.05 }); }
    obs.push(_boxOb(sg, w, yA(sg.a0, sg.b0) - 1, yA(sg.a0, sg.b0) + h + 0.4, 'rockWall'));
  }
  if (o.W) for (const ob of obs) o.W.addObstacle(ob);
  return obs;
}

/**
 * Boulder verge along a polyline: big lumpy boulders (0.55–1.0 u) touching each other, moss on their tops, small
 * stones and (when plantFn is given) grass tufts at their feet. o: { r (0.8), gap (0.1), y0, seed, W, plantFn }.
 * Returns one circle obstacle per boulder.
 */
export function boulderVerge(S, pts, o = {}) {
  const R0 = o.r || 0.9, rng = rngOf(o.seed || 821), yA = typeof o.y0 === 'function' ? o.y0 : () => o.y0 || 0, obs = [], gap = o.gap === undefined ? 0.1 : o.gap;
  for (const sg of _segs(pts)) {
    let t = 0;
    while (t < sg.len + 0.01) {
      const r = R0 * (0.7 + 0.45 * rng()), a = sg.a0 + sg.ta * t, b = sg.b0 + sg.tb * t, gy = yA(a, b), [x, z] = toW(a, b);
      const col = mixC(P2.rockW, P2.rockWL, 0.2 + 0.4 * rng());
      S.rock(r, x, gy + r * 0.42, z, col, { d: r > 0.7 ? 2 : 1, sq: 0.78, l: L.rock, rough: 0.9, jit: 0.05,
        c2: [...mixC(P2.mossTop, P2.mossC, rng() * 0.5), (v) => smooth(0.25 * r, 0.7 * r, v.y) * 0.9] });
      for (let k = 0; k < 2; k++) {                                         // pebbles at the foot, in front
        const ang = rng() * TAU, [px, pz] = toW(a + Math.cos(ang) * r * 0.95, b + Math.sin(ang) * r * 0.95);
        S.rock(0.1 + rng() * 0.1, px, gy + 0.05, pz, mixC(P2.rockWD, P2.rockWL, rng() * 0.5), { d: 0, sq: 0.6, jit: 0.05 });
      }
      if (o.plantFn) for (let k = 0; k < 2; k++) { const ang = rng() * TAU, [px, pz] = toW(a + Math.cos(ang) * r * 0.9, b + Math.sin(ang) * r * 0.9); o.plantFn(rng() < 0.5 ? 'tallgrass' : 'gold', px, gy, pz, rng() * TAU, 0.6 + 0.3 * rng()); }
      obs.push({ type: 'circle', x, z, r: r * 0.9, y0: gy - 1, y1: gy + r * 1.3, kind: 'boulder' });
      t += r * (1.55 + gap) + rng() * 0.1;
    }
  }
  if (o.W) for (const ob of obs) o.W.addObstacle(ob);
  return obs;
}

/**
 * r2-B: grass and leafy mounds spilling over the path and plaza edges (plants rooted just off the walked surface, so
 * plantsOnRoad stays 0, leaning over it). Walks the road (W.roadAt / W.atS / W.pathHalfAt / W.onPath) and the
 * perimeters of o.rects [{ a0, a1, b0, b1 }] (plazas); skips water, the outside of the corridor (verges) and
 * o.skip(a, b). o: { s0, s1 (arc range, default the whole road), step (0.4), p (0.55 chance per side), seed, rects,
 * skip }. Queues through plantFn(kind, x, y, z, ry, s). Returns the number placed.
 */
export function edgeSpill(W, plantFn, o = {}) {
  const rng = rngOf(o.seed || 901), step = o.step || 0.4, pr = o.p === undefined ? 0.55 : o.p, skip = o.skip || (() => false);
  const R = W.road, s0 = o.s0 === undefined ? (R ? R.s0 : 0) : o.s0, s1 = o.s1 === undefined ? (R ? R.total : 0) : o.s1;
  let n = 0;
  const put = (a, b) => {
    if ((W.onPath && W.onPath(a, b)) || (W.excessAB && W.excessAB(a, b) > -0.05) || skip(a, b)) return;
    const [x, z] = toW(a, b), y = W.heightAt(x, z); if (!(y > LAY.water + 0.05)) return;
    const patch = vnoise(a * 0.6, b * 0.6, 905), r = rng();
    const kind = r < 0.5 ? 'leafy' : r < 0.72 ? 'tallgrass' : r < 0.9 ? 'clover' : 'gold';
    plantFn(kind, x, y, z, rng() * TAU, (kind === 'tallgrass' ? 0.55 : 0.7) * (0.75 + 0.5 * patch) * (0.85 + 0.3 * rng())); n++;
  };
  if (R && W.atS && W.pathHalfAt) for (let s = s0; s < s1; s += step * (0.7 + 0.6 * rng())) {
    const p = W.roadAt(s), ph = W.pathHalfAt(p.a, p.b);
    for (const side of [-1, 1]) {
      if (rng() > pr * (0.5 + vnoise(s * 0.15, side, 907))) continue;
      const q = W.atS(s, side * (ph + 0.06 + rng() * 0.3)); const [a, b] = toAB(q.x, q.z); put(a, b);
    }
  }
  for (const rc of o.rects || []) {
    const per = 2 * (rc.a1 - rc.a0 + rc.b1 - rc.b0);
    for (let t = 0; t < per; t += step * (0.7 + 0.6 * rng())) {
      if (rng() > pr) continue;
      const off = 0.08 + rng() * 0.25; let a, b, u = t;
      if (u < rc.b1 - rc.b0) { a = rc.a0 - off; b = rc.b0 + u; } else if ((u -= rc.b1 - rc.b0) < rc.a1 - rc.a0) { a = rc.a0 + u; b = rc.b1 + off; }
      else if ((u -= rc.a1 - rc.a0) < rc.b1 - rc.b0) { a = rc.a1 + off; b = rc.b1 - u; } else { u -= rc.b1 - rc.b0; a = rc.a1 - u; b = rc.b0 - off; }
      put(a, b);
    }
  }
  return n;
}

/**
 * r4-B: a puddle on the path that reads as water, not a hole: a lit wet rim (darkened stone, a thin lighter lip), a
 * dark-blue surface (value ~15 %, never near-black) with a faint pale sky sheen toward the far edge, glossy. At world
 * (x, y = path surface, z), radii rr (across) and rz (along), yaw rot. Static soup, ~40 tris.
 */
export function puddle(S, x, y, z, rr, rz, rot, o = {}) {
  const rim = mulC(mixC(P2.flagD, P2.stoneD, 0.5), 0.75), lip = mixC(P2.stone, P2.cope, 0.4);
  S.cyl(rr * 1.18, 0.01, x, y + 0.004, z, rim, { n: 10, l: L.rock, rough: 0.4, r: [0, rot, 0], rz: rz * 1.18, jit: 0.03 });   // wet rim
  S.cyl(rr * 1.04, 0.01, x, y + 0.008, z, lip, { n: 10, l: L.plain, rough: 0.3, r: [0, rot, 0], rz: rz * 1.04, jit: 0.03 });  // lit lip
  S.cyl(rr, 0.012, x, y + 0.012, z, o.col || P2.puddle, { n: 10, l: L.plain, rough: 0.08, r: [0, rot, 0], rz, jit: 0.03,
    c2: [...P2.puddleSky, (v) => smooth(-0.2 * rr, 0.9 * rr, v.x * 0.7 - v.z * 0.7) * 0.55] });              // sheen on one side
}

export function buildGround(S) {
  const { a0, b0, b1 } = LAY.land, st = 0.5, nb = Math.round((b1 - b0) / st), na = 48;
  const V = [];
  for (let j = 0; j <= nb; j++) {
    const b = b0 + j * st, a1 = shoreA(b);
    for (let i = 0; i <= na; i++) {
      const a = a0 + (a1 - a0) * i / na, [x, z] = toW(a, b);
      V.push([x, 0, z, groundCol(a, b), a, b]);
    }
  }
  const at = (i, j) => V[j * (na + 1) + i];
  for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
    const p00 = at(i, j), p10 = at(i + 1, j), p01 = at(i, j + 1), p11 = at(i + 1, j + 1);
    const am = (p00[4] + p11[4]) / 2, bm = (p00[5] + p11[5]) / 2, layer = rimK(am, bm) > 0.55 ? L.dirt : L2L.moss;
    if ((i + j) & 1) { S.tri(p00, p01, p10, null, layer, 0.95); S.tri(p10, p01, p11, null, layer, 0.95); }
    else { S.tri(p00, p01, p11, null, layer, 0.95); S.tri(p00, p11, p10, null, layer, 0.95); }
  }
  // sides of the land down below the water: a dark earth band over stone, along the shore and the three outer edges
  const side = (pts, out) => {
    const [ox, oz] = toW(out[0], out[1]);
    for (let k = 0; k < pts.length - 1; k++) {
      let p = pts[k], q = pts[k + 1]; const f = vnoise(k * 0.4, 3, 361);
      if (-(q[1] - p[1]) * ox + (q[0] - p[0]) * oz < 0) [p, q] = [q, p];     // (q - p) × up must point out of the land
      const e = mixC(P2.earth, P2.earthD, f), s = mixC(P2.blockD, P2.block, f * 0.6);
      S.quad([p[0], -0.35, p[1]], [q[0], -0.35, q[1]], [q[0], 0, q[1]], [p[0], 0, p[1]], e, L.dirt, 0.95);
      S.quad([p[0], -1.8, p[1]], [q[0], -1.8, q[1]], [q[0], -0.35, q[1]], [p[0], -0.35, p[1]], s, L.rock, 0.95);
    }
  };
  const back = [], front = [], left = [], right = [];
  for (let j = 0; j <= nb; j++) { const b = b0 + j * st; back.push(toW(shoreA(b), b)); front.push(toW(a0, b)); }
  for (let i = 0; i <= na; i++) { left.push(toW(a0 + (shoreA(b0) - a0) * i / na, b0)); right.push(toW(a0 + (shoreA(b1) - a0) * i / na, b1)); }
  side(back, [1, 0]); side(front, [-1, 0]); side(left, [0, -1]); side(right, [0, 1]);
  // pale stepping stones: flat, slightly domed, a darker underside rim so they sit in the moss
  const rng = rngOf(371);
  for (const s of STONES) {
    const [x, z] = toW(s.a, s.b), c = mixC(P2.stone, P2.stoneD, rng() * 0.35);
    S.cyl(s.r * 1.08, 0.06, x, 0.02, z, mulC(P2.stoneD, 0.7), { n: 7, l: L.rock, r: [0, s.rot, 0], rz: s.r * 0.85 });
    S.cyl(s.r, 0.07, x, 0.07, z, c, { n: 7, l: L.rock, rough: 0.8, r: [0, s.rot, 0], rz: s.r * 0.8, rt: 0.85 });
  }
}

/** Test rows of the verge builders (?bverge=1, sandbox only): a hedge, a rock wall, a boulder verge, a shrub group. */
export function demoVerges(S, W, plantFn, extra = {}) {
  hedge(S, [[-13.4, 0.2], [-10.2, 0.2], [-8.6, 1.8]], { W, seed: 861 });
  rockWall(S, [[-13.4, 2.6], [-10.6, 3.4]], { W, seed: 862 });
  boulderVerge(S, [[-7.6, 0.4], [-5.2, 3.0]], { W, seed: 863, plantFn });
  if (extra.shrub) for (const [a, b, R] of [[-14.6, 4.6, 0.8], [-13.6, 5.4, 0.6], [-15.2, 5.8, 0.55]]) { const o = extra.shrub(S, a, b, R, Math.round(a * 13 + b * 7)); W.addObstacle({ type: 'circle', x: o.x, z: o.z, r: o.r, y0: -1, y1: 2, kind: 'bush' }); }
}

/**
 * Meadow scatter (instances queued through l2-plants.js `plant`): plume clumps along the arcs (1.5 rows, heights by
 * clump, shorter at the band edges), the golden grass patch, clover drifts, speck flowers on the rims; the chest with
 * its lamp. Returns the lamp light source.
 */
export function populateMeadow(S, W, plantFn, chestFn) {
  const rng = rngOf(381), stoneNear = (a, b, m) => STONES.some((s) => Math.hypot(s.a - a, s.b - b) < s.r + m);
  const nearChest = (a, b, m) => Math.hypot(a - CHEST.a, b - CHEST.b) < m;
  // plumes
  for (let i = 0; i < ARCS.length; i++) {
    const A = ARCS[i], len = A.r * (A.t1 - A.t0) * Math.PI / 180, n = Math.round(len / 0.3);
    for (let k = 0; k < n; k++) {
      const u = (k + rng() * 0.6) / n, deg = A.t0 + (A.t1 - A.t0) * u;
      for (let row = 0; row < (k % 2 === 0 ? 2 : 1); row++) {
        const rr = A.r + (rng() - 0.5) * A.w * 1.1, [ca, cb] = arcPt(rr, deg), hk = 0.85 + 0.4 * vnoise(u * 6 + i * 3, 1, 391);
        const m = 3 + Math.floor(rng() * 3);
        for (let j = 0; j < m; j++) {
          const a = ca + (rng() - 0.5) * 0.55, b = cb + (rng() - 0.5) * 0.55, pk = plumeK(a, b);
          if (pk < 0.15 || stoneNear(a, b, 0.15) || nearChest(a, b, 0.9)) continue;
          const [x, z] = toW(a, b), s = hk * (0.72 + 0.36 * pk) * (0.88 + 0.24 * rng());
          plantFn(rng() < 0.3 ? 'plume1' : 'plume', x, 0, z, rng() * TAU, [s * (0.9 + 0.2 * rng()), s, s * (0.9 + 0.2 * rng())]);
        }
      }
    }
  }
  // golden grass: a dense patch (jittered grid) and a few clumps along the band edges
  for (let a = GOLD.a - GOLD.r; a <= GOLD.a + GOLD.r; a += 0.4) for (let b = GOLD.b - GOLD.r; b <= GOLD.b + GOLD.r; b += 0.4) {
    const ja = a + (rng() - 0.5) * 0.3, jb = b + (rng() - 0.5) * 0.3, d = Math.hypot(ja - GOLD.a, jb - GOLD.b) / GOLD.r;
    if (d > 1 - 0.25 * vnoise(ja * 1.3, jb * 1.3, 393) || plumeK(ja, jb) > 0.55) continue;
    const [x, z] = toW(ja, jb); plantFn('gold', x, 0, z, rng() * TAU, (0.85 + 0.35 * (1 - d)) * (0.85 + 0.3 * rng()));
  }
  for (let k = 0; k < 28; k++) {
    const A = ARCS[k % 3], deg = A.t0 + (A.t1 - A.t0) * rng(), [a, b] = arcPt(A.r - A.w * 0.75 - rng() * 0.4, deg);
    if (stoneNear(a, b, 0.2) || nearChest(a, b, 0.8)) continue;
    const [x, z] = toW(a, b); plantFn('gold', x, 0, z, rng() * TAU, 0.7 + 0.3 * rng());
  }
  // clover drifts over the whole land, denser in the clearing (clustered, not uniform); speck flowers on the dark rims
  const { a0, b0, b1 } = LAY.land;
  sproutDrifts(plantFn, { a0: a0 + 0.3, a1: LAY.land.a1, b0: b0 + 0.3, b1: b1 - 0.3, n: 2600, seed: 387,
    accept: (a, b) => a < shoreA(b) - 0.3 && a > a0 + 0.2 && Math.abs(b) < b1 - 0.3 && plumeK(a, b) < 0.45 && !stoneNear(a, b, 0.05) && !nearChest(a, b, 0.5) });
  const SPK = [P2.pink, P2.purple, P2.orange, P2.yellow, P2.pink];
  for (let k = 0, placed = 0; k < 12000 && placed < 900; k++) {
    const a = a0 + 0.3 + rng() * (LAY.land.a1 - a0), b = b0 + 0.3 + rng() * (b1 - b0 - 0.6), rk = rimK(a, b);
    if (a > shoreA(b) - 0.3 || rk < 0.3 || rng() > rk) continue;
    const [x, z] = toW(a, b), c = SPK[Math.floor(rng() * SPK.length)];
    plantFn('speck', x, 0, z, rng() * TAU, 0.8 + 0.5 * rng(), mulC(c, 0.9 + 0.2 * rng())); placed++;
  }
  // chest with a glowing lamp beside it
  chestFn(S, CHEST.a, CHEST.b, 0, 0, W);
  const la = CHEST.a - 0.55, lb = CHEST.b + 0.55, [lx, lz] = toW(la, lb);
  S.box(0.06, 0.55, 0.06, lx, 0.27, lz, P2.iron, { l: L.metal, jit: 0 });
  S.box(0.24, 0.05, 0.24, lx, 0.56, lz, P2.iron, { l: L.metal, jit: 0, r: [0, Math.PI / 4, 0] });
  S.box(0.2, 0.24, 0.2, lx, 0.7, lz, P2.lampHot, { emis: 0.7, jit: 0, r: [0, Math.PI / 4, 0] });
  S.box(0.26, 0.05, 0.26, lx, 0.84, lz, P2.iron, { l: L.metal, jit: 0, r: [0, Math.PI / 4, 0] });
  return { x: lx, y: 0.8, z: lz, color: 0xffb060, intensity: 3.8, range: 5.5, flicker: 1, kind: 'chestLamp' };
}
