// Level 2 garden island (observed in the garden reference, SCENE-BRIEF L2.2): a raised square platform of stone blocks
// rising out of dark water, front stairs with side cheeks, a low stone wall along the front topped by a dark iron fence
// and a gate between two lamp pillars, a stone-paved path to the cottage door, raised beds (lavender, white lilies, tall
// grass, a red white-spotted mushroom), a small chest, stone lamp posts; the cottage (block stone walls, curved terracotta
// tiles in courses, an arched purple door, a warm window, a blue banner with a crescent, lanterns by the door) and a big
// tree beside it. Our own proportions and palette; no silhouette is traced from the reference.
//
// The camera has a fixed 45° yaw, so only faces toward −a (the front) and the tops are ever seen: front faces get block
// detail, sides and backs are plain boxes (they still cast shadows and close the silhouettes).
import * as THREE from 'three';
import { L, mixC, mulC, C } from '../soup.js';
import { PI, TAU, lerp, smooth } from '../state.js';
import { L2L } from './l2-texels.js';
import { LAY, P2, toW, rngOf } from './l2-common.js';
import { bigTree, shrub } from './l2-trees.js';
import { demoVerges } from './l2-ground.js';
import { G } from '../state.js';
import { plant } from './l2-plants.js';

const I = LAY.island, ST = LAY.stairs, TOP = I.top, RY = [0, PI / 4, 0];
const GATE = { b0: ST.b0 + 0.25, b1: ST.b1 - 0.25 };            // pillar centres
export const COTTAGE = { a0: 15.6, a1: 20.4, b0: -15.2, b1: -7.2, wall: 3.1, ridge: 2.6 };
const DOOR = { b: -11, w: 1.2, h: 1.75 }, WIN = { b: -13.55, w: 0.85, y0: 1.15, h: 0.85 };
export const BEDS = [
  { a0: 9.9, a1: 12.5, b0: -17.3, b1: -13.0, fill: 'lavender' }, { a0: 13.1, a1: 15.0, b0: -17.3, b1: -13.0, fill: 'lily' },
  { a0: 9.9, a1: 12.5, b0: -9.0, b1: -4.7, fill: 'lavender2' }, { a0: 13.1, a1: 15.0, b0: -9.0, b1: -4.7, fill: 'grass' },
];
export const G_CHEST = { a: 14.5, b: -12.55 };
export const MUSH = { a: 14.1, b: -5.6 };
export const LAMP_POSTS = [{ a: 12.8, b: -12.45 }, { a: 12.8, b: -9.55 }];

/** Box in road space: centre (a, b), bottom at y; la = extent along a, lb = along b. */
function bx(S, a, b, y, la, lb, h, col, o = {}) { const [x, z] = toW(a, b); o.r = RY; return S.box(lb, h, la, x, y + h / 2, z, col, o); }

/**
 * Front face of block masonry: rows of blocks of random length between b0..b1 and y0..y1, face at a (blocks extend
 * `depth` toward +a). Holes {b0, b1, y0, y1} are left open; a dark mortar plate sits behind the blocks.
 */
function blockFace(S, o) {
  const rng = rngOf(o.seed || 1), rows = [], holes = o.holes || [], gap = o.gap === undefined ? 0.035 : o.gap;
  for (let y = o.y0; y < o.y1 - 0.01; y += o.rowH) rows.push([y, Math.min(o.y1, y + o.rowH)]);
  rows.forEach(([y0, y1], ri) => {
    let b = o.b0 - (ri & 1 ? o.len * 0.5 : 0) * rng();
    while (b < o.b1 - 0.01) {
      const len = o.len * (0.65 + 0.7 * rng());
      let s0 = Math.max(o.b0, b), s1 = Math.min(o.b1, b + len); b += len;
      let parts = [[s0, s1]];
      for (const hl of holes) {
        if (y1 <= hl.y0 + 0.001 || y0 >= hl.y1 - 0.001) continue;
        parts = parts.flatMap(([p0, p1]) => { const out = []; if (p0 < hl.b0) out.push([p0, Math.min(p1, hl.b0)]); if (p1 > hl.b1) out.push([Math.max(p0, hl.b1), p1]); return out; });
      }
      for (const [p0, p1] of parts) {
        if (p1 - p0 < 0.06) continue;
        const c = mixC(mixC(o.cD, o.c, rng()), o.cL, rng() < 0.15 ? 0.6 : rng() * 0.25), bulge = rng() * 0.05;
        bx(S, o.a + o.depth / 2 - bulge, (p0 + p1) / 2, y0 + gap / 2, o.depth, p1 - p0 - gap, y1 - y0 - gap, c, { l: o.layer, rough: 0.9, jit: 0.04 });
      }
    }
  });
  // mortar plate: its front sits at 0.45·depth, behind door and window panes that stand in the openings
  bx(S, o.a + o.depth * 0.7, (o.b0 + o.b1) / 2, o.y0, o.depth * 0.5, o.b1 - o.b0, o.y1 - o.y0, o.mortar || mulC(P2.blockD, 0.45), { l: L.plain, jit: 0 });
}

export function buildGarden(S, W, lights) {
  const rng = rngOf(501), mid = (I.b0 + I.b1) / 2;
  // ------------------------------------------------ platform: front face in blocks, the rest as plain stone mass
  blockFace(S, { a: I.a0, b0: I.b0, b1: I.b1, y0: -1.8, y1: TOP, rowH: 0.46, len: 1.15, depth: 0.7, c: P2.block, cD: P2.blockD, cL: P2.blockL, layer: L2L.dstone, seed: 503,
    holes: [{ b0: ST.b0 + 0.02, b1: ST.b1 - 0.02, y0: -2, y1: 2 }] });
  bx(S, (I.a0 + 0.7 + I.a1) / 2, mid, -1.8, I.a1 - I.a0 - 0.7, I.b1 - I.b0, TOP + 1.8 - 0.12, P2.blockD, { l: L2L.dstone, jit: 0 });
  // top: dark garden soil with moss, light coping stones along the edges
  // r2-B: a lit moss top (was near-black soil: behind the cottage it read as a black slab wider than the house)
  bx(S, (I.a0 + I.a1) / 2, mid, TOP - 0.12, I.a1 - I.a0 - 0.1, I.b1 - I.b0 - 0.1, 0.12, mixC(P2.mossA, P2.mossC, 0.4), { l: L2L.moss, jit: 0 });
  for (let b = I.b0; b < I.b1 - 0.01; b += 0.7) {                       // front coping, except over the stairs
    const b1 = Math.min(I.b1, b + 0.7); if (b1 > ST.b0 && b < ST.b1) continue;
    bx(S, I.a0 + 0.28, (b + b1) / 2, TOP, 0.62, b1 - b - 0.04, 0.12, mixC(P2.cope, P2.wallL, rng()), { l: L.mason, jit: 0.05 });
  }
  // ------------------------------------------------ stairs with side cheeks
  const nS = 7, run = (ST.a1 - ST.a0) / nS, rise = TOP / nS;
  for (let k = 0; k < nS; k++) {
    const a0 = ST.a0 + k * run, top = (k + 1) * rise;
    bx(S, (a0 + ST.a1) / 2, (ST.b0 + ST.b1) / 2, -1.8, ST.a1 - a0, ST.b1 - ST.b0 - 0.5, top + 1.8, mixC(P2.blockD, P2.block, 0.5 + 0.3 * rng()), { l: L2L.dstone, jit: 0.03 });
    bx(S, a0 + run / 2 + 0.02, (ST.b0 + ST.b1) / 2, top - 0.07, run + 0.04, ST.b1 - ST.b0 - 0.5, 0.07, mixC(P2.cope, P2.wallL, 0.5 * rng()), { l: L.mason, jit: 0.04 });   // light tread
  }
  for (const b of [ST.b0 + 0.12, ST.b1 - 0.12]) for (let k = 0; k < nS; k++) {
    const a0 = ST.a0 + k * run;
    bx(S, (a0 + ST.a1) / 2, b, -1.8, ST.a1 - a0, 0.26, (k + 1) * rise + 1.8 + 0.3, mixC(P2.block, P2.blockL, 0.3 * rng()), { l: L2L.dstone, jit: 0.03 });
  }
  // ------------------------------------------------ low wall along the front (with the fence) and the sides
  const fy = TOP, wallH = 0.42;
  const frontRuns = [[I.b0 + 0.05, GATE.b0 - 0.32], [GATE.b1 + 0.32, I.b1 - 0.05]];
  for (const [b0, b1] of frontRuns) {
    blockFace(S, { a: I.a0 + 0.08, b0, b1, y0: fy, y1: fy + wallH, rowH: 0.21, len: 0.55, depth: 0.36, c: P2.cwall, cD: P2.cwallD, cL: P2.wallL, layer: L.mason, seed: 511 + b0 * 10, gap: 0.03 });
    bx(S, I.a0 + 0.26, (b0 + b1) / 2, fy + wallH, 0.44, b1 - b0, 0.08, P2.cope, { l: L.mason, jit: 0.03 });
    // iron fence: bars every 0.2 u with spear tips, two rails
    const n = Math.round((b1 - b0) / 0.2);
    for (let k = 0; k <= n; k++) {
      const b = lerp(b0 + 0.08, b1 - 0.08, k / n), [x, z] = toW(I.a0 + 0.26, b);
      S.box(0.04, 0.72, 0.04, x, fy + wallH + 0.08 + 0.36, z, P2.iron, { l: L.metal, rough: 0.5, jit: 0 });
      S.cone(0.045, 0.1, x, fy + wallH + 0.08 + 0.77, z, P2.iron, { n: 4, l: L.metal, rough: 0.5, jit: 0 });
    }
    for (const hy of [0.14, 0.62]) bx(S, I.a0 + 0.26, (b0 + b1) / 2, fy + wallH + 0.08 + hy, 0.05, b1 - b0 - 0.1, 0.05, P2.iron, { l: L.metal, rough: 0.5, jit: 0 });
    W.addObstacle({ type: 'box', ...centreBox(I.a0 + 0.26, (b0 + b1) / 2, 0.6, b1 - b0), y0: fy - 1, y1: fy + 1.3, kind: 'gardenWall' });
  }
  for (const b of [I.b0 + 0.22, I.b1 - 0.22]) {                          // r2-B: side walls run the island's full depth
    bx(S, (I.a0 + 0.5 + I.a1) / 2, b, fy, I.a1 - I.a0 - 0.5, 0.4, wallH, P2.cwall, { l: L.mason, jit: 0.04 });
    bx(S, (I.a0 + 0.5 + I.a1) / 2, b, fy + wallH, I.a1 - I.a0 - 0.5, 0.46, 0.08, P2.cope, { l: L.mason, jit: 0.03 });
    W.addObstacle({ type: 'box', ...centreBox((I.a0 + I.a1) / 2, b, I.a1 - I.a0, 0.5), y0: fy - 1, y1: fy + 1, kind: 'gardenWall' });
  }
  // ------------------------------------------------ gate pillars with lamp tops, the gate leaves (open inward)
  for (const b of [GATE.b0, GATE.b1]) {
    const pa = I.a0 + 0.3;
    bx(S, pa, b, fy, 0.62, 0.62, 1.55, mixC(P2.cwall, P2.wallL, 0.3), { l: L.mason });
    bx(S, pa, b, fy + 1.55, 0.74, 0.74, 0.12, P2.cope, { l: L.mason });
    bx(S, pa, b, fy + 1.67, 0.34, 0.34, 0.36, P2.lampHot, { emis: 0.55, jit: 0 });
    for (const [da, db] of [[-0.17, -0.17], [-0.17, 0.17], [0.17, -0.17], [0.17, 0.17]]) bx(S, pa + da, b + db, fy + 1.67, 0.05, 0.05, 0.36, P2.iron, { l: L.metal, jit: 0 });
    bx(S, pa, b, fy + 2.03, 0.46, 0.46, 0.08, P2.iron, { l: L.metal, jit: 0 });
    const [x, z] = toW(pa - 0.1, b); lights.push({ x, y: fy + 1.9, z, color: 0xffb060, intensity: 5.0, range: 6.5, flicker: 1, kind: 'gateLamp' });
    W.addObstacle({ type: 'circle', ...centre(pa, b), r: 0.45, y0: fy - 1, y1: fy + 2.2, kind: 'pillar' });
  }
  for (const [b0, s] of [[GATE.b0 + 0.3, 1], [GATE.b1 - 0.3, -1]]) {        // each leaf swings 50° inward from its pillar
    const len = (GATE.b1 - GATE.b0 - 0.6) / 2 - 0.05, ang = 0.85;
    for (let k = 0; k <= 5; k++) {
      const t = k / 5 * len, a = I.a0 + 0.3 + Math.sin(ang) * t, b = b0 + s * Math.cos(ang) * t, [x, z] = toW(a, b);
      S.box(0.04, 0.95, 0.04, x, fy + 0.55, z, P2.iron, { l: L.metal, rough: 0.5, jit: 0 });
      S.cone(0.04, 0.09, x, fy + 1.07, z, P2.iron, { n: 4, l: L.metal, jit: 0 });
    }
    for (const hy of [0.2, 0.88]) { const [x0, z0] = toW(I.a0 + 0.3, b0), [x1, z1] = toW(I.a0 + 0.3 + Math.sin(ang) * len, b0 + s * Math.cos(ang) * len); S.seg([x0, fy + hy, z0], [x1, fy + hy, z1], 0.025, 0.025, P2.iron, { n: 4, l: L.metal, jit: 0 }); }
  }
  // ------------------------------------------------ paved path from the gate to the door
  for (let a = I.a0 + 0.05; a < COTTAGE.a0 - 0.05; a += 0.5) {
    for (let k = 0; k < 3; k++) {
      const w = 0.62, b = DOOR.b - 0.66 + k * 0.66 + ((Math.floor(a * 2) & 1) ? 0.22 : -0.1);
      if (b - w / 2 < DOOR.b - 1.0 || b + w / 2 > DOOR.b + 1.05) { bx(S, a + 0.25, Math.max(DOOR.b - 0.98 + 0.2, Math.min(DOOR.b + 0.98 - 0.2, b)), TOP, 0.46, 0.38, 0.05, mixC(P2.flag, P2.flagD, rng()), { l: L2L.flag, rough: 0.8, jit: 0.04 }); continue; }
      bx(S, a + 0.25, b, TOP, 0.46, w - 0.05, 0.05, mixC(P2.flag, P2.flagD, rng() * 0.8), { l: L2L.flag, rough: 0.8, jit: 0.05 });
    }
  }
  // ------------------------------------------------ raised beds
  for (const bd of BEDS) {
    const ca = (bd.a0 + bd.a1) / 2, cb = (bd.b0 + bd.b1) / 2, la = bd.a1 - bd.a0, lb = bd.b1 - bd.b0, h = 0.34;
    blockFace(S, { a: bd.a0, b0: bd.b0, b1: bd.b1, y0: TOP, y1: TOP + h, rowH: 0.17, len: 0.5, depth: 0.22, c: P2.cwall, cD: P2.cwallD, cL: P2.wallL, layer: L.mason, seed: 521 + bd.a0 * 7 + bd.b0, gap: 0.025 });
    for (const b of [bd.b0 + 0.1, bd.b1 - 0.1]) bx(S, ca, b, TOP, la, 0.2, h, P2.cwall, { l: L.mason, jit: 0.04 });
    bx(S, bd.a1 - 0.1, cb, TOP, 0.2, lb, h, P2.cwallD, { l: L.mason, jit: 0.04 });
    bx(S, ca, cb, TOP, la - 0.36, lb - 0.36, h - 0.04, P2.soil, { l: L.dirt, jit: 0.05 });
    W.addObstacle({ type: 'box', ...centreBox(ca, cb, la, lb), y0: TOP - 1, y1: TOP + 0.9, kind: 'bed' });
    // planting (r1-B: overflowing green): a dense jittered grid, tallest at the back (toward the cottage); the bed's
    // flower (lavender / lilies) in drifts between tall grass, leafy mounds filling the gaps and spilling over the
    // front and side rims, so the soil hardly shows. Lamps light it warm (the pooled practicals).
    const top = TOP + h - 0.04, prng = rngOf(531 + Math.round(bd.b0 * 10)), na = 8, nb = Math.round(lb / 0.42);
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
      const fi = i / (na - 1), a = lerp(bd.a0 + 0.3, bd.a1 - 0.3, fi) + (prng() - 0.5) * 0.18, b = lerp(bd.b0 + 0.3, bd.b1 - 0.3, j / (nb - 1)) + (prng() - 0.5) * 0.2, [x, z] = toW(a, b);
      if (bd === BEDS[3] && Math.hypot(a - MUSH.a, b - MUSH.b) < 0.6) continue;
      const drift = Math.sin(b * 1.7 + bd.a0) * 0.5 + 0.5, r = prng();
      let kind;
      if (bd.fill === 'grass') kind = r < 0.5 ? 'tallgrass' : r < 0.75 ? 'leafy' : 'lavender';
      else if (bd.fill === 'lily') kind = r < 0.3 + 0.3 * drift ? 'lily' : r < 0.75 ? 'tallgrass' : 'leafy';
      else kind = r < 0.35 + 0.3 * drift ? 'lavender' : r < 0.72 ? 'tallgrass' : 'leafy';
      if (fi < 0.2 && kind === 'tallgrass') kind = 'leafy';                  // low front row
      const sc = kind === 'tallgrass' ? 0.8 + 0.4 * fi : kind === 'leafy' ? 1.0 + 0.3 * prng() : 1.0 + 0.2 * fi;
      plant(kind, x, top, z, prng() * TAU, sc * (0.85 + 0.3 * prng()), lampTint(a, b));
    }
    // spill over the rims: leafy mounds on the front and side edges, hanging a little outward
    for (let b = bd.b0 + 0.25; b < bd.b1 - 0.1; b += 0.45 + prng() * 0.2) { const [x, z] = toW(bd.a0 + 0.06, b); plant('leafy', x, TOP + h + 0.01, z, prng() * TAU, 0.9 + 0.35 * prng(), lampTint(bd.a0, b)); }
    for (const eb of [bd.b0 + 0.06, bd.b1 - 0.06]) for (let a = bd.a0 + 0.4; a < bd.a1 - 0.2; a += 0.6 + prng() * 0.3) { const [x, z] = toW(a, eb); plant(prng() < 0.6 ? 'leafy' : 'tallgrass', x, TOP + h + 0.01, z, prng() * TAU, 0.85 + 0.3 * prng(), lampTint(a, eb)); }
    // r2-B: overflow past the border: low mounds and lilies on the floor against the bed wall (front and path sides)
    for (let b = bd.b0 + 0.2; b < bd.b1 - 0.1; b += 0.38 + prng() * 0.22) { if (prng() < 0.25) continue; const [x, z] = toW(bd.a0 - 0.14 - prng() * 0.1, b); plant(prng() < 0.75 ? 'leafy' : 'lily', x, TOP, z, prng() * TAU, 0.95 + 0.35 * prng(), lampTint(bd.a0, b)); }
    const inner = Math.abs(bd.b0 - DOOR.b) < Math.abs(bd.b1 - DOOR.b) ? bd.b0 - 0.14 : bd.b1 + 0.14;
    for (let a = bd.a0 + 0.2; a < bd.a1 - 0.1; a += 0.45 + prng() * 0.25) { if (prng() < 0.3) continue; const [x, z] = toW(a, inner); plant('leafy', x, TOP, z, prng() * TAU, 0.85 + 0.3 * prng(), lampTint(a, inner)); }
  }
  // ------------------------------------------------ mushroom, chest, lamp posts, grass in the corners
  { const [x, z] = toW(MUSH.a, MUSH.b), y = TOP + 0.3;
    S.cyl(0.11, 0.38, x, y + 0.19, z, P2.mushW, { n: 7, rt: 0.8, l: L.plain });
    S.sph(0.34, x, y + 0.42, z, P2.mushR, { w: 10, h: 5, sc: [1, 0.62, 1], l: L.plain, rough: 0.5, emis: 0.01 });
    const sr = rngOf(541);
    for (let k = 0; k < 9; k++) {                                            // white spots on the upper cap
      const ang = sr() * TAU, el = 0.35 + sr() * 0.9, nx = Math.cos(ang) * Math.cos(el), ny = Math.sin(el), nz = Math.sin(ang) * Math.cos(el);
      S.box(0.08, 0.035, 0.08, x + nx * 0.33, y + 0.42 + ny * 0.34 * 0.62, z + nz * 0.33, P2.mushW, { jit: 0, emis: 0.02, q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, ny / 0.62, nz).normalize()) });
    }
    W.addObstacle({ type: 'circle', x, z, r: 0.35, y0: TOP - 1, y1: TOP + 1, kind: 'mushroom' });
  }
  chest(S, G_CHEST.a, G_CHEST.b, TOP, 0.2, W);
  for (const lp of LAMP_POSTS) {
    bx(S, lp.a, lp.b, TOP, 0.3, 0.3, 0.12, P2.cwallD, { l: L.mason }); bx(S, lp.a, lp.b, TOP + 0.12, 0.16, 0.16, 0.9, P2.cwall, { l: L.mason });
    bx(S, lp.a, lp.b, TOP + 1.02, 0.24, 0.24, 0.24, P2.lampHot, { emis: 0.4, jit: 0 }); bx(S, lp.a, lp.b, TOP + 1.26, 0.34, 0.34, 0.07, P2.cope, { l: L.mason });
    const [x, z] = toW(lp.a, lp.b); lights.push({ x, y: TOP + 1.2, z, color: 0xffaa58, intensity: 4.6, range: 5.8, flicker: 1, kind: 'lampPost' });
    W.addObstacle({ type: 'circle', x, z, r: 0.25, y0: TOP - 1, y1: TOP + 1.5, kind: 'lampPost' });
  }
  for (const [a, b] of [[15.3, -17.5], [15.3, -4.5], [10.2, -12.7], [9.8, -9.25], [15.4, -12.9], [15.4, -9.1], [9.7, -17.4], [9.7, -4.6]]) { const [x, z] = toW(a, b); plant('tallgrass', x, TOP, z, rng() * TAU, 0.85); plant('leafy', x + 0.15, TOP, z - 0.1, rng() * TAU, 0.8); }
  if (G.params && G.params.bverge === '1') demoVerges(S, W, plant, { shrub });   // builder test rows (sandbox only)
  // ------------------------------------------------ r2-B: planting beside and behind the cottage (the back corners)
  { const pr = rngOf(571), tA = 18.4, tB = -5.4;
    for (const [b0, b1] of [[I.b0 + 0.45, COTTAGE.b0 - 0.1], [COTTAGE.b1 + 0.1, I.b1 - 0.45]]) for (let a = COTTAGE.a0 - 0.3; a < I.a1 - 0.25; a += 0.46) for (let b = b0; b < b1; b += 0.44) {   // r3-B: sparser grid (triangles)
      const ja = a + (pr() - 0.5) * 0.25, jb = b + (pr() - 0.5) * 0.25; if (Math.hypot(ja - tA, jb - tB) < 0.75 || pr() < 0.15) continue;
      const back = (ja - COTTAGE.a0) / (I.a1 - COTTAGE.a0), r = pr(), [x, z] = toW(ja, jb);
      const kind = r < 0.3 + 0.3 * back ? 'tallgrass' : r < 0.62 ? 'leafy' : r < 0.82 ? 'lavender' : r < 0.93 ? 'lily' : 'plume1';
      plant(kind, x, TOP, z, pr() * TAU, (0.85 + 0.3 * back) * (0.85 + 0.3 * pr()), lampTint(ja, jb));
    }
    shrub(S, 19.6, -16.6, 0.75, 573, TOP);
  }
  // ------------------------------------------------ cottage and the big tree beside it
  cottage(S, W, lights);
  const t = bigTree(S, 18.4, -5.4, 551, 0.95, TOP);
  W.addObstacle({ type: 'circle', x: t.x, z: t.z, r: t.r, y0: TOP - 1, y1: TOP + 4, kind: 'tree' });
}

const centre = (a, b) => { const [x, z] = toW(a, b); return { x, z }; };
/** Box obstacle in road space (extent la along a, lb along b) → {x, z, hx, hz, rot}: box x axis along b. */
const centreBox = (a, b, la, lb) => { const [x, z] = toW(a, b); return { x, z, hx: lb / 2, hz: la / 2, rot: -PI / 4 }; };
export { centreBox, centre, bx };

/**
 * Warm instance tint for plants near the garden lamps (road a, b): the pooled lights only reach a few texels at plant
 * scale, so the warm pool is also baked into the instance colour (up to +25 % red, −25 % blue next to a lamp).
 */
const WARM_AT = [...LAMP_POSTS, { a: I.a0 + 0.3, b: GATE.b0 }, { a: I.a0 + 0.3, b: GATE.b1 }, { a: COTTAGE.a0 - 0.4, b: DOOR.b - 1.15 }, { a: COTTAGE.a0 - 0.4, b: DOOR.b + 1.15 }, { a: COTTAGE.a0 - 0.6, b: WIN.b }];
export function lampTint(a, b) {
  let k = 0; for (const l of WARM_AT) k = Math.max(k, smooth(2.6, 0.4, Math.hypot(a - l.a, b - l.b)));
  return [1 + 0.25 * k, 1 + 0.04 * k, 1 - 0.25 * k];
}

/** Small wooden chest with gold bands, at (a, b) on height y. */
export function chest(S, a, b, y, ry, W) {
  const w = 0.62, d = 0.42, h = 0.34;
  bx(S, a, b, y, d, w, h, P2.wood, { l: L2L.plank });
  bx(S, a, b, y + h, d + 0.02, w + 0.02, 0.14, mixC(P2.wood, P2.woodD, 0.3), { l: L2L.plank });
  for (const db of [-0.2, 0.2]) bx(S, a, b + db, y - 0.01, d + 0.04, 0.06, h + 0.16, P2.goldT, { l: L.metal, rough: 0.4, jit: 0 });
  bx(S, a - d / 2 - 0.01, b, y + h - 0.12, 0.04, 0.1, 0.12, P2.goldT, { l: L.metal, rough: 0.4, emis: 0.04, jit: 0 });
  if (W) { const [x, z] = toW(a, b); W.addObstacle({ type: 'box', x, z, hx: w / 2 + 0.05, hz: d / 2 + 0.05, rot: -PI / 4, y0: y - 1, y1: y + 0.6, kind: 'chest' }); }
}

function cottage(S, W, lights) {
  const K = COTTAGE, y0 = TOP, y1 = TOP + K.wall, ridgeY = y1 + K.ridge, ra = (K.a0 + K.a1) / 2, rng = rngOf(561);
  const doorTop = DOOR.h + DOOR.w / 2;
  // front wall: rubble-stone blocks with the door and window openings; mass behind
  blockFace(S, { a: K.a0, b0: K.b0, b1: K.b1, y0, y1, rowH: 0.38, len: 0.62, depth: 0.45, c: P2.cwall, cD: P2.cwallD, cL: P2.wallL, layer: L2L.dstone, seed: 563, gap: 0.04,
    holes: [{ b0: DOOR.b - DOOR.w / 2 - 0.16, b1: DOOR.b + DOOR.w / 2 + 0.16, y0, y1: y0 + doorTop + 0.2 }, { b0: WIN.b - WIN.w / 2 - 0.1, b1: WIN.b + WIN.w / 2 + 0.1, y0: y0 + WIN.y0 - 0.1, y1: y0 + WIN.y0 + WIN.h + 0.1 }],
    mortar: mulC(P2.cwallD, 0.4) });
  bx(S, ra + 0.2, (K.b0 + K.b1) / 2, y0, K.a1 - K.a0 - 0.4, K.b1 - K.b0, K.wall, P2.cwallD, { l: L2L.dstone, jit: 0 });
  // arched door: purple planks, a semicircle head, light stone voussoirs round it, iron studs and ring
  const da = K.a0 + 0.12;
  bx(S, da + 0.02, DOOR.b, y0, 0.1, DOOR.w, DOOR.h, P2.door, { l: L.wood, jit: 0.03 });
  const nA = 8;
  for (let k = 0; k < nA; k++) {
    const t0 = k / nA * PI, t1 = (k + 1) / nA * PI, r = DOOR.w / 2, cy = y0 + DOOR.h;
    const [x, z] = toW(da + 0.05, DOOR.b);
    const p = (t, rr, aa) => { const [xx, zz] = toW(aa, DOOR.b - Math.cos(t) * rr); return [xx, cy + Math.sin(t) * rr, zz]; };
    // door head wedge (two triangles facing the camera, −a)
    S.tri(p(t0, 0, da + 0.05), p(t1, r, da + 0.05), p(t0, r, da + 0.05), mixC(P2.door, P2.doorD, 0.25), L.wood, 0.9);
    // voussoir: a block on the arch ring
    const tm = (t0 + t1) / 2, [vx, vz] = toW(K.a0 - 0.02, DOOR.b - Math.cos(tm) * (r + 0.12));
    S.box(0.24, 0.17, 0.5, vx, cy + Math.sin(tm) * (r + 0.12), vz, mixC(P2.frame, P2.wallL, rng() * 0.5), { l: L.mason, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, PI / 4, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -(tm - PI / 2))), jit: 0.04 });
    void x; void z;
  }
  for (const s of [-1, 1]) bx(S, K.a0 - 0.02, DOOR.b + s * (DOOR.w / 2 + 0.1), y0, 0.5, 0.2, DOOR.h, mixC(P2.frame, P2.wallL, 0.2), { l: L.mason });   // jambs
  for (let k = 0; k < 4; k++) bx(S, da + 0.03, DOOR.b - DOOR.w / 2 + 0.15 + k * 0.3, y0 + 0.05, 0.04, 0.03, DOOR.h + 0.35 - Math.abs(k - 1.5) * 0.12, P2.doorD, { jit: 0 });   // plank seams
  bx(S, da + 0.02, DOOR.b + 0.3, y0 + 0.85, 0.05, 0.1, 0.1, P2.goldT, { l: L.metal, rough: 0.4, emis: 0.05, jit: 0 });   // ring
  bx(S, K.a0 - 0.2, DOOR.b, y0 - 0.02, 0.4, DOOR.w + 0.5, 0.08, P2.cope, { l: L.mason });   // door step
  // window: warm glowing pane, dark cross, stone sill
  bx(S, K.a0 + 0.2, WIN.b, y0 + WIN.y0, 0.1, WIN.w, WIN.h, P2.lamp, { emis: 0.42, jit: 0 });
  bx(S, K.a0 + 0.12, WIN.b, y0 + WIN.y0, 0.05, 0.06, WIN.h, P2.woodD, { jit: 0 }); bx(S, K.a0 + 0.12, WIN.b, y0 + WIN.y0 + WIN.h * 0.48, 0.05, WIN.w, 0.06, P2.woodD, { jit: 0 });
  bx(S, K.a0 - 0.1, WIN.b, y0 + WIN.y0 - 0.12, 0.34, WIN.w + 0.3, 0.12, P2.cope, { l: L.mason });
  bx(S, K.a0 - 0.02, WIN.b, y0 + WIN.y0 + WIN.h, 0.3, WIN.w + 0.24, 0.14, P2.frame, { l: L.mason });
  { const [x, z] = toW(K.a0 - 0.6, WIN.b); lights.push({ x, y: y0 + WIN.y0 + 0.3, z, color: 0xffa860, intensity: 3.0, range: 5, flicker: 0, kind: 'window' }); }
  // lanterns either side of the door on iron brackets
  for (const s of [-1, 1]) {
    const lb = DOOR.b + s * (DOOR.w / 2 + 0.55), ly = y0 + 1.75;
    bx(S, K.a0 - 0.2, lb, ly + 0.42, 0.4, 0.05, 0.05, P2.iron, { l: L.metal, jit: 0 });
    bx(S, K.a0 - 0.36, lb, ly, 0.24, 0.24, 0.32, P2.lampHot, { emis: 0.6, jit: 0 });
    bx(S, K.a0 - 0.36, lb, ly + 0.32, 0.3, 0.3, 0.07, P2.iron, { l: L.metal, jit: 0 }); bx(S, K.a0 - 0.36, lb, ly - 0.05, 0.28, 0.28, 0.05, P2.iron, { l: L.metal, jit: 0 });
    const [x, z] = toW(K.a0 - 0.6, lb); lights.push({ x, y: ly + 0.15, z, color: 0xffb060, intensity: 3.6, range: 6, flicker: 1, kind: 'doorLantern' });
  }
  // banner: iron rod out of the wall, blue cloth, a gold crescent drawn in small blocks
  { const bb = WIN.b - WIN.w / 2 - 0.62, top = y0 + 2.35, w = 0.6, h = 1.05;
    bx(S, K.a0 - 0.25, bb, top, 0.5, 0.05, 0.05, P2.iron, { l: L.metal, jit: 0 });
    bx(S, K.a0 - 0.5, bb, top - 0.05, 0.05, w + 0.1, 0.05, P2.iron, { l: L.metal, jit: 0 });
    bx(S, K.a0 - 0.5, bb, top - h - 0.05, 0.04, w, h, P2.banner, { l: L.cloth, sway: 0.05, jit: 0 });
    bx(S, K.a0 - 0.5, bb, top - h - 0.17, 0.04, w * 0.5, 0.12, P2.banner, { l: L.cloth, sway: 0.06, jit: 0 });   // notched tail
    const px = 0.06;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const r = Math.hypot(i, j), r2 = Math.hypot(i - 1.6, j + 0.8);
      if (r <= 4.2 && r2 > 3.4) bx(S, K.a0 - 0.53, bb + i * px, top - h * 0.48 + j * px, 0.02, px, px, P2.crescent, { emis: 0.08, jit: 0 });
    }
  }
  // roof: a dark underlay, then curved (barrel) tiles in courses on the front slope, a ridge of larger tiles
  const eaveA = K.a0 - 0.4, eaveY = y1 - 0.05, rb0 = K.b0 - 0.45, rb1 = K.b1 + 0.45;
  const slope = (t) => [lerp(eaveA, ra, t), lerp(eaveY, ridgeY, t)];   // t = 0 eave → 1 ridge
  { const [a0, yA] = slope(0), [a1, yB] = slope(1), len = Math.hypot(a1 - a0, yB - yA), ang = Math.atan2(yB - yA, a1 - a0);
    for (const side of [1, -1]) {       // front underlay, back slope (plain)
      const am = side > 0 ? (a0 + a1) / 2 : ra + (ra - (a0 + a1) / 2), [x, z] = toW(am, (rb0 + rb1) / 2);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, PI / 4, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), side > 0 ? ang : -ang));
      S.box(rb1 - rb0, 0.14, len, x, (yA + yB) / 2 - 0.08, z, side > 0 ? mulC(P2.tileD, 0.55) : P2.tileD, { l: L2L.tile, q, jit: 0 });
    }
    // barrel tiles: half tubes running down the slope; each course overlaps the one below and ends in a dark mouth
    const cols = Math.round((rb1 - rb0) / 0.5), courses = Math.round(len / 0.48), tr = 0.22;
    const ux = Math.cos(ang), uy = Math.sin(ang);      // down-slope direction in (a, y) is (−ux, −uy)
    for (let c = 0; c < courses; c++) for (let k = 0; k < cols; k++) {
      const t0 = c / courses, t1 = (c + 1) / courses, b = rb0 + (k + 0.5) * (rb1 - rb0) / cols + ((c & 1) ? 0.04 : -0.04);
      const tone = rng(), col = mixC(mixC(P2.tileD, P2.tile, 0.55 + 0.45 * tone), P2.tileL, rng() < 0.12 ? 0.5 : 0);
      const [aA, yA0] = slope(t0), [aB, yB0] = slope(t1), nSeg = 4;
      for (let s = 0; s < nSeg; s++) {
        const f0 = s / nSeg * PI, f1 = (s + 1) / nSeg * PI, w0 = -Math.cos(f0) * tr, w1 = -Math.cos(f1) * tr, h0 = Math.sin(f0) * tr, h1 = Math.sin(f1) * tr;
        // surface point: along slope (a, y) + normal of the slope (−uy, ux) * h, across b by w
        // the lower end stands proud (lip, +0.07 off the slope) and catches the light; the upper end tucks under the
        // next course in shadow: each course reads as a row of curved tiles
        const P = (aa, yy, w, h, lip) => { const hh = h + lip; const [x, z] = toW(aa - uy * hh, b + w); return [x, yy + ux * hh + 0.02, z]; };
        const crown = 0.7 + 0.45 * Math.sin((f0 + f1) / 2), lo = mulC(col, crown * 1.18), hi = mulC(col, crown * 0.5);
        const p0 = P(aA, yA0, w0, h0, 0.07), p1 = P(aA, yA0, w1, h1, 0.07), p2 = P(aB, yB0, w1, h1, 0), p3 = P(aB, yB0, w0, h0, 0);
        S.quad([...p0, lo], [...p1, lo], [...p2, hi], [...p3, hi], null, L2L.tile, 0.8);
        // mouth: the lower end of the tube, a dark ring segment facing down the slope
        const Pm = (w, h, f) => { const hh = (h + 0.07) * f; const [x, z] = toW(aA - uy * hh, b + w * f); return [x, yA0 + ux * hh + 0.02, z]; };
        S.tri(Pm(w1, h1, 1), Pm(w0, h0, 1), Pm(0, 0, 0), mulC(P2.tileD, 0.45), L.plain, 0.9);   // faces down the slope
      }
    }
    // ridge: bigger round tiles along b
    for (let b = rb0; b < rb1 - 0.01; b += 0.42) {
      const [x0, z0] = toW(ra, b), [x1, z1] = toW(ra, Math.min(rb1, b + 0.46));
      S.seg([x0, ridgeY + 0.06, z0], [x1, ridgeY + 0.06, z1], 0.2, 0.2, mixC(P2.tileD, P2.tile, 0.5 + rng() * 0.3), { n: 6, l: L2L.tile });
    }
  }
  W.addObstacle({ type: 'box', ...centreBox(ra, (K.b0 + K.b1) / 2, K.a1 - K.a0, K.b1 - K.b0), y0: TOP - 1, y1: ridgeY, kind: 'cottage' });
}
export { DOOR, WIN };
