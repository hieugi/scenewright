// Level 2 trees and leafy masses, built into the static soup. Light from above everywhere: every crown, lobe and tier
// grades from a dark underside to a lit top (the moon key is high), with leaf texels (l2-texels: leaf, hedge, needle).
//   shrub         rounded leafy shrub: 3–6 overlapping lumpy lobes, hedge texels
//   hedge         dense trimmed hedge along a polyline: an uneven box mass, a rounded lit top, dark foot (tight verges)
//   cone pine     5–6 stacked needle tiers, each with a drooping skirt and lit tufts round its hem
//   big tree      thick trunk with root flare, four layers of lumpy blob crowns, lighter on top, bright top lobes
//   round tree    a smaller big tree (what the old spiral-tree calls now build)
// The spiral crowns are gone (user decision 2026-11-26): spiralDisc / spiralBushes / spiralTree keep their names and
// signatures so older layout code still runs, but build a leafy lobe, a shrub cluster and a round tree instead.
import * as THREE from 'three';
import { L, mixC, mulC, vnoise } from '../soup.js';
import { smooth, TAU, PI } from '../state.js';
import { L2L } from './l2-texels.js';
import { P2, toW, rngOf } from './l2-common.js';

const SQ = Math.SQRT1_2;
/** Unit normal facing the camera horizontally, turned by `yawJit` (rad), raised `elev` (rad) above the horizon. */
export function facing(elev, yawJit = 0) {
  const c = Math.cos(elev), y = Math.atan2(SQ, SQ) + yawJit;
  return new THREE.Vector3(Math.sin(y) * c, Math.sin(elev), Math.cos(y) * c);
}

/**
 * One lumpy leaf lobe at world (x, y, z), radius r: a deformed icosahedron graded from a dark underside to a lit top.
 * o: { col, colL, colD, d (subdivision, 1), layer (hedge), sc ([1.05, 0.82, 1.05]), sway, lump (0.32), top (lit-top
 * strength 0..1, 1) }.
 */
export function leafLobe(S, x, y, z, r, o = {}) {
  const sd = (o.seed === undefined ? x * 7.3 + z * 3.1 : o.seed), lump = o.lump === undefined ? 0.32 : o.lump, top = o.top === undefined ? 1 : o.top;
  const col = o.col || P2.hedge, colL = o.colL || P2.hedgeL, colD = o.colD || P2.hedgeD;
  S.ico(r, x, y, z, mixC(colD, col, 0.55), { d: o.d === undefined ? 1 : o.d, l: o.layer === undefined ? L2L.hedge : o.layer, rough: 0.92, sway: o.sway || 0, jit: 0.05,
    sc: o.sc || [1.05, 0.82, 1.05],
    deform: (v) => { const f = 1 - lump * 0.5 + lump * vnoise(v.x * 2.1 / r + sd, v.z * 2.1 / r + v.y * 1.7 / r, 7); v.multiplyScalar(f); },
    c2: [...mixC(col, colL, 0.35 + 0.55 * top), (v) => smooth(-0.15 * r, 0.7 * r, v.y)] });
}

/** Rounded leafy shrub at road (a, b), radius R; y0 = ground height. Returns { a, b, R, x, z, r } (r: obstacle radius). */
export function shrub(S, a, b, R, seed, y0 = 0, o = {}) {
  const rng = rngOf(seed), [x, z] = toW(a, b), n = R > 0.8 ? 5 : 3 + Math.floor(rng() * 2), tone = rng();
  const col = mixC(P2.hedge, o.col || P2.leafy, tone * 0.5), colL = mixC(P2.hedgeL, P2.leafyL, tone * 0.4);
  leafLobe(S, x, y0 + R * 0.72, z, R, { col, colL, d: R > 0.7 ? 2 : 1, sway: 0.04, seed: rng() * 50 });
  for (let k = 0; k < n; k++) {
    const ang = k / n * TAU + rng() * 0.8, d = R * (0.45 + 0.2 * rng()), rr = R * (0.48 + 0.2 * rng()), [lx, lz] = toW(a + Math.cos(ang) * d, b + Math.sin(ang) * d);
    leafLobe(S, lx, y0 + rr * 0.7 + R * 0.18 * rng(), lz, rr, { col, colL, sway: 0.05, seed: rng() * 50 });
  }
  leafLobe(S, x + (rng() - 0.5) * R * 0.3, y0 + R * 1.25, z + (rng() - 0.5) * R * 0.3, R * 0.45, { col, colL: mixC(colL, P2.leafL, 0.4), sway: 0.06, seed: rng() * 50 });   // lit crown
  return { a, b, R, x, z, r: R * 0.85 };
}

/**
 * Dense trimmed hedge along a road-space polyline [[a, b], ...]: per 0.55 u a section box (width and height wobble a
 * little: trimmed by hand), a rounded lumpy top of squashed lobes lit from above, leaves bulging on the faces, a dark
 * foot. o: { w (0.95), h (1.35), y0 (0 or (a, b) → ground height), seed, W (adds the obstacles), gapEnds (false) }.
 * Returns box obstacles, one per polyline segment (kind 'hedge').
 */
export function hedge(S, pts, o = {}) {
  const w = o.w || 0.95, h = o.h || 1.35, rng = rngOf(o.seed || 851), yA = typeof o.y0 === 'function' ? o.y0 : () => o.y0 || 0, obs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], len = Math.hypot(a1 - a0, b1 - b0); if (len < 1e-4) continue;
    const ta = (a1 - a0) / len, tb = (b1 - b0) / len, [dx, dz] = toW(ta, tb), yaw = Math.atan2(dx, dz), n = Math.max(1, Math.round(len / 0.55)), st = len / n;
    for (let k = 0; k <= n; k++) {
      if (k === n && i < pts.length - 2) continue;                          // the next segment starts here
      const t = k * st, a = a0 + ta * t, b = b0 + tb * t, gy = yA(a, b), [x, z] = toW(a, b);
      const hh = h * (0.93 + 0.12 * rng()), ww = w * (0.94 + 0.1 * rng()), tone = rng();
      const col = mixC(P2.hedge, P2.leafy, 0.25 * tone);
      // body: dark at the foot, lit toward the top edge
      S.box(ww, hh - ww * 0.3, st * 1.15 + 0.08, x, gy + (hh - ww * 0.3) / 2, z, mixC(P2.hedgeD, col, 0.35), { l: L2L.hedge, rough: 0.95, jit: 0.04, r: [0, yaw, 0],
        c2: [...mixC(col, P2.hedgeL, 0.25), (v) => smooth(-0.45 * hh, 0.5 * hh, v.y)] });
      // rounded top: a squashed lobe per section, the lit face of the hedge
      leafLobe(S, x, gy + hh - ww * 0.32, z, ww * 0.62, { col, colL: mixC(P2.hedgeL, P2.leafyL, 0.3 * rng()), sc: [1.0, 0.62, 1.0], lump: 0.26, sway: 0.02, seed: rng() * 50 });
      // leaf bulges on both long faces, at random heights (breaks the straight trimmed face a little)
      for (const side of [-1, 1]) if (rng() < 0.7) {
        const [bx, bz] = toW(a - tb * side * ww * 0.42, b + ta * side * ww * 0.42), br = ww * (0.26 + 0.12 * rng());
        leafLobe(S, bx, gy + hh * (0.3 + 0.45 * rng()), bz, br, { col, colL: mixC(col, P2.hedgeL, 0.5), top: 0.7, sway: 0.02, seed: rng() * 50 });
      }
    }
    // dark soil strip at the foot
    { const [x, z] = toW((a0 + a1) / 2, (b0 + b1) / 2); S.box(w * 1.2, 0.04, len + 0.2, x, yA((a0 + a1) / 2, (b0 + b1) / 2) + 0.02, z, P2.rimD, { l: L.dirt, jit: 0, r: [0, yaw, 0] }); }
    const [x0, z0] = toW(a0, b0), [x1, z1] = toW(a1, b1), gy = yA((a0 + a1) / 2, (b0 + b1) / 2);
    obs.push({ type: 'box', x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: len / 2 + w * 0.3, hz: w / 2, rot: Math.atan2(z1 - z0, x1 - x0), y0: gy - 1, y1: gy + h + 0.3, kind: 'hedge' });
  }
  if (o.W) for (const ob of obs) o.W.addObstacle(ob);
  return obs;
}

/** (Spiral crowns removed.) Kept for old callers: one leafy lobe of radius o.R at o.p. */
export function spiralDisc(S, o) {
  const [x, y, z] = o.p; leafLobe(S, x, y, z, o.R, { d: o.R > 0.7 ? 2 : 1, sway: o.sway || 0.04 });
}

/** (Spiral bushes removed.) Cluster of rounded leafy shrubs around (a, b): returns [{a, b, R, x, z, r}] as before. */
export function spiralBushes(S, a, b, n, seed, spread = 2.2) {
  const rng = rngOf(seed), out = [];
  for (let k = 0; k < n; k++) {
    let ca = 0, cb = 0, R = 0, ok = false;
    for (let t = 0; t < 30 && !ok; t++) {
      ca = a + (rng() - 0.5) * spread * 1.3; cb = b + (rng() - 0.5) * spread * 2; R = 0.6 + rng() * 0.5;
      ok = out.every((o) => Math.hypot(o.a - ca, o.b - cb) > (o.R + R) * 0.8);
    }
    if (!ok) continue;
    out.push(shrub(S, ca, cb, R, seed * 31 + k));
  }
  return out;
}

/** (Spiral trees removed.) A round leafy tree of about the same height H at (a, b). Returns { x, z, r }. */
export function spiralTree(S, a, b, seed, H = 3.4) { return roundTree(S, a, b, seed, H); }

/** Smaller layered blob tree, total height ≈ H + 1.5. Returns { x, z, r }. */
export function roundTree(S, a, b, seed, H = 3.4, y0 = 0) { return bigTree(S, a, b, seed, Math.max(0.55, H / 4.2), y0); }

/** Tiered cone pine at (a, b): stacked needle tiers lit from above, a drooping skirt and lit tufts round each hem. */
export function conePine(S, a, b, seed, H = 5, y0 = 0) {
  const rng = rngOf(seed), [x, z] = toW(a, b), tiers = 5 + (rng() < 0.5 ? 1 : 0), v0 = S.verts;
  S.cyl(0.16, H * 0.22, x, H * 0.11, z, P2.barkD, { n: 6, l: L.wood, rt: 0.7 });
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1), r = (1.0 - f * 0.7) * (0.92 + rng() * 0.16), hh = H * (0.3 - f * 0.06), y = H * (0.14 + f * 0.62), ry = rng() * TAU;
    const cD = mixC(P2.pineD, P2.pine, 0.3 + f * 0.3), cL = mixC(P2.pine, P2.pineL, 0.6 + f * 0.4);
    // needle tier: dark at its hem (in the shade of the tier above), lit on its upper slope
    S.cone(r, hh, x, y + hh / 2, z, cD, { n: 10, l: L2L.needle, rough: 0.9, r: [0, ry, 0], sway: 0.04 + f * 0.1, c2: [...cL, (v) => smooth(-0.5 * hh, 0.1 * hh, v.y)] });
    // drooping skirt: a short frustum below the hem, darker underneath
    S.cyl(r * 1.06, 0.12, x, y + 0.0, z, mulC(P2.pineD, 0.75), { n: 10, l: L2L.needle, rt: 0.82, r: [0, ry + 0.3, 0], sway: 0.05 + f * 0.1 });
    // lit tufts round the hem: small cones pointing out and down
    const nt = 6 + Math.round(4 * (1 - f));
    for (let j = 0; j < nt; j++) {
      const ang = j / nt * TAU + ry + rng() * 0.3, tx = x + Math.cos(ang) * r * 0.9, tz = z + Math.sin(ang) * r * 0.9;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(ang), -0.3, Math.sin(ang)).normalize());
      S.cone(0.13 + 0.06 * (1 - f), 0.34, tx, y + 0.14, tz, mixC(cD, cL, 0.65 + 0.35 * rng()), { n: 4, l: L2L.needle, q, sway: 0.06 + f * 0.1, jit: 0.06 });
    }
  }
  S.cone(0.12, 0.5, x, H * 0.97, z, P2.pineL, { n: 5, l: L2L.needle, sway: 0.2 });    // lit leader at the top
  if (y0) for (let v = v0; v < S.verts; v++) S.P[v * 3 + 1] += y0;
  return { x, z, r: 0.55 };
}

/** Big tree with stacked blob crowns at (a, b): four layers of lumpy crowns, dark undersides, lit tops, bright top lobes. */
export function bigTree(S, a, b, seed, k = 1, y0 = 0) {
  const rng = rngOf(seed), [x, z] = toW(a, b), H = 3.2 * k, v0 = S.verts;
  S.cyl(0.62 * k, 0.5, x, 0.2, z, P2.barkD, { n: 8, l: L.wood, rt: 0.6 });
  S.cyl(0.36 * k, H, x, H / 2, z, P2.bark, { n: 8, l: L.wood, rt: 0.7, c2: [...P2.barkD, (v) => smooth(0, -0.5 * H, v.y)] });
  for (let j = 0; j < 4; j++) { const ang = j * 1.6 + 0.4; S.seg([x, H * 0.62, z], [x + Math.cos(ang) * 1.1 * k, H * 0.95, z + Math.sin(ang) * 1.1 * k], 0.14 * k, 0.08 * k, P2.bark, { n: 5, l: L.wood }); }
  // layers: [count, radius, height (×H), spread]; each layer lighter than the one below (the moon from above)
  const layers = [[4, 1.15, 0.92, 1.25], [4, 1.0, 1.3, 0.95], [3, 0.85, 1.68, 0.6], [2, 0.62, 2.0, 0.28]];
  layers.forEach(([n, r, yk, spread], li) => {
    const lift = li / (layers.length - 1);
    for (let i = 0; i < n; i++) {
      const ang = i / n * TAU + li * 0.9 + rng() * 0.5, cx = x + Math.cos(ang) * spread * k, cz = z + Math.sin(ang) * spread * k, cy = H * yk + (rng() - 0.5) * 0.25 * k;
      const rad = r * k * (0.88 + rng() * 0.24);
      leafLobe(S, cx, cy, cz, rad, { d: rad > 0.8 ? 2 : 1, layer: L2L.leaf, sc: [1.08, 0.74, 1.08], lump: 0.34, sway: 0.1, seed: rng() * 50,
        col: mixC(P2.leafD, P2.leaf, 0.55 + lift * 0.35), colL: mixC(P2.leaf, P2.leafL, 0.45 + lift * 0.5), colD: mulC(P2.leafD, 0.8) });
      // a bright leaf clump on the top of the lobe (catches the moon)
      if (rng() < 0.75) leafLobe(S, cx + (rng() - 0.5) * rad * 0.5, cy + rad * 0.55, cz + (rng() - 0.5) * rad * 0.5, rad * 0.42, { d: 1, layer: L2L.leaf, sc: [1.1, 0.6, 1.1], sway: 0.12,
        seed: rng() * 50, col: mixC(P2.leaf, P2.leafL, 0.5), colL: mixC(P2.leafL, P2.goldL, 0.2), colD: P2.leaf });
    }
  });
  if (y0) for (let v = v0; v < S.verts; v++) S.P[v * 3 + 1] += y0;      // stands on a platform
  return { x, z, r: 0.6 * k };
}
