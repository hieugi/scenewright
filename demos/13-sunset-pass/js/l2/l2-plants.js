// Level 2 small plants: one template per kind (built once as a Soup), placed as instances (one InstancedMesh per kind,
// MAT.plant: world material with wind sway phased per instance). scenewright-procedural vegetation.md §1–2: the unit is the plant
// and the clump; heights vary inside a clump; bands and patches come from low-frequency masks.
//   plume   astilbe-like feathery spike: thin green stem, a tapering stack of cream puffs, two shorter side spikes
//   plume1  single tall spike variant
//   gold    golden grass clump: arching yellow-green blades with drooping seed heads (foxtail / wheat)
//   clover  bright 3-leaf sprout, flat leaves (normals up so it reads like lit ground)
//   speck   tiny wild flower: one coloured dot on a short stem (per-instance colour: pink, purple, orange)
//   lavender clump of purple spikes; lily: six-petal white blooms on stems with long leaves; tallgrass; reed (with cattails)
//   leafy   broad-leaf mound with a few small flowers (bed fill that spills over the edges)
import * as THREE from 'three';
import { Soup, L, mixC, mulC } from '../soup.js';
import { TAU, lerp } from '../state.js';
import { MAT } from '../look.js';
import { P2, LAY, instanced, normalsUp, rngOf } from './l2-common.js';
import { autoLampPools } from './l2-light.js';
import { reflectPlants } from './l2-water.js';

const LIST = {};
/** Queue one plant instance of `kind` at world (x, y, z). */
export function plant(kind, x, y, z, ry = 0, s = 1, c = null) { (LIST[kind] || (LIST[kind] = [])).push({ x, y, z, ry, s, c }); }
export const plantCount = () => Object.fromEntries(Object.entries(LIST).map(([k, v]) => [k, v.length]));

// thin two-sided blade from base (x, z) leaning toward angle `ang` by `lean`, height h, width w; colour base → tip
function blade(S, x, z, ang, h, w, lean, c0, c1, sway = 0.6, curve = 0.5) {
  const ca = Math.cos(ang), sa = Math.sin(ang), px = -sa * w, pz = ca * w;
  const A = [x - px, 0, z - pz, c0], B = [x + px, 0, z + pz, c0];
  const M = [x + ca * lean * curve * 0.5, h * 0.55, z + sa * lean * curve * 0.5, mixC(c0, c1, 0.5)];
  const T = [x + ca * lean, h, z + sa * lean, c1];
  // two quads to the bend, then the tip; both faces (no back-face holes from any side)
  const Ml = [M[0] - px * 0.6, M[1], M[2] - pz * 0.6, M[3]], Mr = [M[0] + px * 0.6, M[1], M[2] + pz * 0.6, M[3]];
  const o = { swayV: true };
  for (const [p, q, r] of [[A, B, Mr], [A, Mr, Ml], [Ml, Mr, T]]) {
    S.tri(p, q, r, null, L.plain, 0.9, { sway: sway * (r[1] / h) }); S.tri(p, r, q, null, L.plain, 0.9, { sway: sway * (r[1] / h) });
  }
  return o;
}
// per-vertex sway by height: Soup.tri takes one sway per triangle; re-write it per vertex from y afterwards
function swayByHeight(S, v0, h, k = 0.7) { for (let v = v0; v < S.verts; v++) S.S[v * 4 + 2] = k * Math.max(0, S.P[v * 3 + 1]) / h; }

// feathery tuft: a 3-sided bipyramid (6 tris, cheap enough for dense bands), upper half lit, rotated by `rot` about y
function puff(S, x, y, z, w, h, rot, cTop, cBot, emis) {
  const T = [x, y + h * 0.6, z, cTop], B = [x, y - h * 0.4, z, cBot], R = [];
  for (let k = 0; k < 3; k++) { const a = rot + k * TAU / 3; R.push([x + Math.cos(a) * w, y, z + Math.sin(a) * w, mixC(cTop, cBot, 0.35)]); }
  for (let k = 0; k < 3; k++) { const p = R[k], q = R[(k + 1) % 3]; S.tri(T, q, p, null, L.plain, 0.9, { emis }); S.tri(B, p, q, null, L.plain, 0.9, { emis: emis * 0.4 }); }
}

// r2-B: cheap cream plumes (≤ 120 tris, was ~165): a clump of 2–3 visible stems, each topped by a compact head of 3–4
// stacked puffs (cream #efe6c4, lit tip, darker base, faint emissive for the bloom), so a head reads as a 3–6 px cream
// blob on a stem instead of a spray of lone white pixels. variant 1: one tall stem with a small side spike.
function stemPrism(S, x0, z0, x1, y1, z1, r, c0, c1) {                           // triangular prism, no caps (6 tris)
  const P = [];
  for (let k = 0; k < 3; k++) { const a = k * TAU / 3 + 0.4, ca = Math.cos(a) * r, sa = Math.sin(a) * r; P.push([[x0 + ca, 0, z0 + sa, c0], [x1 + ca * 0.7, y1, z1 + sa * 0.7, c1]]); }
  for (let k = 0; k < 3; k++) { const [a0, a1] = P[k], [b0, b1] = P[(k + 1) % 3]; S.tri(a0, b0, b1, null, L.plain, 0.9); S.tri(a0, b1, a1, null, L.plain, 0.9); }
}
function tPlume(variant) {
  // r3-B: soft fluffy heads: smooth-shaded rounded blobs (ico, smooth normals), 2-tone: cream #efe6c4 on the lit top,
  // a warm tan shadow side underneath; 1–2 overlapping blobs per stem so the silhouette is round, not frosty spikes
  const S = new Soup(), rng = rngOf(401 + variant), H = variant ? 1.36 : 1.2;
  const cS0 = mulC(P2.stem, 0.7), cS1 = mixC(P2.stem, P2.grassTL, 0.35);
  blade(S, 0, 0, 0.3, 0.36, 0.06, 0.26, mulC(P2.stem, 0.55), mixC(P2.stem, P2.grassTL, 0.3), 0.3, 0.8);
  const blob = (x, y, z, w, hh, emis) => S.ico(w, x, y, z, P2.plumeB, { d: 0, sc: [1, hh / w, 1], smooth: true, l: L.plain, rough: 0.95, jit: 0.05, emis,
    c2: [...mixC(P2.plume, P2.plumeT, 0.4 * rng()), (v) => Math.max(0, Math.min(1, 0.35 + v.y / hh * 0.9))] });
  const stems = variant ? [[0, 0, H, 2], [-0.1, 0.07, H * 0.72, 1]] : [[0, 0, H, 2], [0.12, 0.05, H * 0.8, 1], [-0.09, -0.1, H * 0.66, 1]];
  for (const [ox, oz, h, n] of stems) {
    const tx = ox * 1.6, tz = oz * 1.6, len = h * 0.3, w = 0.075 * (0.9 + 0.2 * rng());
    stemPrism(S, ox * 0.3, oz * 0.3, tx, h - len * 0.8, tz, 0.02, cS0, cS1);
    blob(tx, h - len * 0.45, tz, w, len * 0.5, 0.06);
    if (n > 1) blob(tx + (rng() - 0.5) * 0.04, h - len * 0.02, tz + (rng() - 0.5) * 0.04, w * 0.72, len * 0.3, 0.08);   // smaller upper puff
  }
  if (variant) blob(0.08, H * 0.55, 0.03, 0.045, 0.08, 0.05);                      // small side spike
  swayByHeight(S, 0, H, 0.75);
  return S;
}
function tGold() {
  const S = new Soup(), rng = rngOf(411), H = 0.7;
  for (let k = 0; k < 12; k++) {
    const ang = k / 12 * TAU + rng() * 0.4, h = H * (0.6 + 0.4 * rng()), lean = 0.12 + rng() * 0.12, d = 0.04 + rng() * 0.06;
    blade(S, Math.cos(ang) * d, Math.sin(ang) * d, ang, h, 0.024, lean, P2.goldD, mixC(P2.gold, P2.goldL, 0.3), 0.6, 0.6);
  }
  for (let k = 0; k < 8; k++) {                       // seed heads, nodding outward at the blade tips (lit, yellow-green)
    const ang = k / 8 * TAU + rng(), h = H * (0.75 + 0.35 * rng()), d = 0.1 + rng() * 0.06;
    S.box(0.06, 0.18, 0.06, Math.cos(ang) * d, h, Math.sin(ang) * d, mixC(P2.gold, P2.goldL, 0.4 + 0.6 * rng()), { jit: 0.05, r: [Math.sin(ang) * 0.5, 0, -Math.cos(ang) * 0.5], emis: 0.03 });
  }
  swayByHeight(S, 0, H, 0.6);
  return S;
}
function tClover() {
  const S = new Soup(), y = 0.07;
  S.tri([0, 0, -0.012], [0, 0, 0.012], [0, y, 0], P2.cloverD, L.plain, 0.9);
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * TAU + 0.3, ca = Math.cos(a), sa = Math.sin(a), px = -sa * 0.05, pz = ca * 0.05, r = 0.11;
    const O = [0, y, 0, P2.cloverD], T = [ca * r, y + 0.02, sa * r, P2.clover], Lp = [ca * r * 0.5 + px, y + 0.012, sa * r * 0.5 + pz, P2.clover], Rp = [ca * r * 0.5 - px, y + 0.012, sa * r * 0.5 - pz, P2.clover];
    S.tri(O, Lp, T, null, L.plain, 0.8, { emis: 0.035 }); S.tri(O, T, Rp, null, L.plain, 0.8, { emis: 0.035 });
    S.tri(O, T, Lp, null, L.plain, 0.8, { emis: 0.035 }); S.tri(O, Rp, T, null, L.plain, 0.8, { emis: 0.035 });
  }
  normalsUp(S); swayByHeight(S, 0, 0.1, 0.25);
  return S;
}
function tSpeck() {
  const S = new Soup();
  S.tri([-0.01, 0, 0], [0.01, 0, 0], [0, 0.1, 0], P2.stem, L.plain, 0.9); S.tri([-0.01, 0, 0], [0, 0.1, 0], [0.01, 0, 0], P2.stem, L.plain, 0.9);
  S.box(0.065, 0.05, 0.065, 0, 0.11, 0, [1, 1, 1], { jit: 0, emis: 0.03 });
  normalsUp(S); swayByHeight(S, 0, 0.12, 0.3);
  return S;
}
function tLavender() {
  const S = new Soup(), rng = rngOf(421);
  // r3-B: leaner (~200 tris, was ~360): 3 base blades, 6 spikes on cap-less prisms, 4 longer puffs each
  for (let k = 0; k < 3; k++) blade(S, 0, 0, k * 2.1, 0.22, 0.03, 0.12, mulC(P2.stem, 0.8), mixC(P2.stem, P2.grassTL, 0.3), 0.3);
  for (let k = 0; k < 6; k++) {
    const ang = k / 6 * TAU + rng() * 0.6, d = 0.03 + rng() * 0.1, h = 0.42 + rng() * 0.2, x = Math.cos(ang) * d, z = Math.sin(ang) * d, tx = x * 1.8, tz = z * 1.8;
    stemPrism(S, x, z, tx, h, tz, 0.012, P2.stem, P2.stem);
    for (let j = 0; j < 4; j++) { const c = mixC(P2.lavenderD, P2.lavender, 0.35 + j * 0.2); puff(S, tx + (tx - x) * j * 0.05, h + j * 0.065, tz + (tz - z) * j * 0.05, 0.036 - j * 0.005, 0.1, j * 1.3 + k, mulC(c, 1.1), mulC(c, 0.75), 0.025); }
  }
  swayByHeight(S, 0, 0.6, 0.6);
  return S;
}
// lily: long leaves, three blooms on stems; each bloom is six real petals (three outer, three inner) opening out and up
// from a green base, recurved at the tips, a pale-yellow throat and stamens.
function tLily() {
  const S = new Soup(), rng = rngOf(431);
  for (let k = 0; k < 6; k++) blade(S, 0, 0, k * 1.1 + 0.2, 0.42 + rng() * 0.18, 0.035, 0.24, mulC(P2.stem, 0.7), mixC(P2.stem, P2.grassTL, 0.25), 0.4, 0.9);
  for (let k = 0; k < 3; k++) {
    const ang = k / 3 * TAU + rng() * 0.5, h = 0.55 + rng() * 0.2, x = Math.cos(ang) * 0.08, z = Math.sin(ang) * 0.08;
    S.seg([0, 0, 0], [x, h, z], 0.013, 0.013, P2.stem, { n: 3, jit: 0 });
    const ax = new THREE.Vector3(Math.cos(ang) * 0.6, 1, Math.sin(ang) * 0.6).normalize();   // bloom axis, tilted outward
    const u = new THREE.Vector3().crossVectors(ax, new THREE.Vector3(0, 0, 1)).normalize(), w = new THREE.Vector3().crossVectors(ax, u);
    const P = (r, along, a2) => [x + (u.x * Math.cos(a2) + w.x * Math.sin(a2)) * r + ax.x * along, h + (u.y * Math.cos(a2) + w.y * Math.sin(a2)) * r + ax.y * along, z + (u.z * Math.cos(a2) + w.z * Math.sin(a2)) * r + ax.z * along];
    for (let j = 0; j < 6; j++) {
      const a2 = j / 6 * TAU + (j & 1 ? 0.15 : 0), L1 = j & 1 ? 0.13 : 0.15, sw = 0.045;
      const base = [x, h, z, mixC(P2.stem, P2.lily, 0.5)];
      const m1 = [...P(L1 * 0.45, L1 * 0.5, a2 - sw / (L1 * 0.45)), P2.lily], m2 = [...P(L1 * 0.45, L1 * 0.5, a2 + sw / (L1 * 0.45)), P2.lily];
      const tip = [...P(L1, L1 * 0.62, a2), mulC(P2.lily, 1.04)];      // recurved: the tip bends back out, below the mid-line
      for (const [p, q, r2] of [[base, m1, m2], [m1, tip, m2]]) { S.tri(p, q, r2, null, L.plain, 0.8, { emis: 0.06 }); S.tri(p, r2, q, null, L.plain, 0.8, { emis: 0.06 }); }
    }
    S.box(0.035, 0.05, 0.035, x + ax.x * 0.05, h + ax.y * 0.05, z + ax.z * 0.05, P2.lilyC, { jit: 0, emis: 0.05 });   // throat and stamens
  }
  swayByHeight(S, 0, 0.75, 0.5);
  return S;
}
// leafy bed fill: a mound of broad arching leaves (hosta-like), lit tops, spilling over bed edges
function tLeafy() {
  const S = new Soup(), rng = rngOf(461);
  for (let k = 0; k < 7; k++) {                                                   // r3-B: 7 leaves (was 9)
    const ang = k / 7 * TAU + rng() * 0.5, len = 0.32 + rng() * 0.16, wd = 0.1 + rng() * 0.04, up = 0.16 + rng() * 0.14, ca = Math.cos(ang), sa = Math.sin(ang), px = -sa * wd, pz = ca * wd;
    const c0 = mulC(P2.leafy, 0.55), c1 = mixC(P2.leafy, P2.leafyL, 0.35 + 0.5 * rng()), c2 = mixC(P2.leafy, P2.leafyL, 0.2);
    const B = [ca * 0.02, 0.02, sa * 0.02, c0], M1 = [ca * len * 0.5 + px, up, sa * len * 0.5 + pz, c1], M2 = [ca * len * 0.5 - px, up, sa * len * 0.5 - pz, c1], T = [ca * len, up * 0.55, sa * len, c2], Mc = [ca * len * 0.5, up + 0.03, sa * len * 0.5, c1];
    for (const [p, q, r] of [[B, M1, Mc], [B, Mc, M2], [Mc, M1, T], [Mc, T, M2]]) { S.tri(p, q, r, null, L.plain, 0.85); S.tri(p, r, q, null, L.plain, 0.85); }
  }
  for (let k = 0; k < 3; k++) S.box(0.05, 0.05, 0.05, (rng() - 0.5) * 0.3, 0.26 + rng() * 0.06, (rng() - 0.5) * 0.3, rng() < 0.5 ? P2.lily : P2.pink, { jit: 0.05, emis: 0.05 });   // a few small flowers
  normalsUp(S); swayByHeight(S, 0, 0.35, 0.3);
  return S;
}
function tTallGrass() {
  const S = new Soup(), rng = rngOf(441), H = 0.85;
  for (let k = 0; k < 10; k++) {                                                  // r3-B: 10 blades (was 13)
    const ang = rng() * TAU, h = H * (0.55 + 0.45 * rng()), d = rng() * 0.12;
    blade(S, Math.cos(ang) * d, Math.sin(ang) * d, ang, h, 0.022, 0.1 + rng() * 0.2, mulC(P2.grassT, 0.55), mixC(P2.grassT, P2.grassTL, 0.5 + rng() * 0.5), 0.7, 0.5);
  }
  swayByHeight(S, 0, H, 0.8);
  return S;
}
function tReed() {
  const S = new Soup(), rng = rngOf(451), H = 1.6;
  for (let k = 0; k < 8; k++) {
    const ang = rng() * TAU, h = H * (0.6 + 0.4 * rng()), d = rng() * 0.15, x = Math.cos(ang) * d, z = Math.sin(ang) * d, lx = x + Math.cos(ang) * 0.12, lz = z + Math.sin(ang) * 0.12;
    if (k < 5) blade(S, x, z, ang, h, 0.026, 0.25, mulC(P2.reed, 0.6), mixC(P2.reed, P2.grassTL, 0.3), 0.6, 0.4);
    else { S.seg([x, 0, z], [lx, h, lz], 0.016, 0.016, P2.reed, { n: 3, jit: 0 }); S.box(0.07, 0.22, 0.07, lx, h - 0.12, lz, P2.reedH, { jit: 0.06 }); }
  }
  swayByHeight(S, 0, H, 0.5);
  return S;
}

// r3-B: fallen petals: a few tiny flat petals lying on the stone (normals up, per-instance tint pink / cream / lilac)
function tPetals() {
  const S = new Soup(), rng = rngOf(471);
  for (let k = 0; k < 5; k++) {
    const x = (rng() - 0.5) * 0.4, z = (rng() - 0.5) * 0.4, a = rng() * TAU, ca = Math.cos(a) * 0.045, sa = Math.sin(a) * 0.045, c = [1, 1, 1];
    S.tri([x - ca, 0.012, z - sa, c], [x + sa * 0.6, 0.014, z - ca * 0.6, c], [x + ca, 0.012, z + sa, c], null, L.plain, 0.9, { emis: 0.02 });
  }
  normalsUp(S);
  return S;
}
/** Queue fallen petals over a road-space rect {a0, a1, b0, b1} (plazas, paths near flowers). heightAB(a, b) → y. */
export function scatterPetals(rect, n, heightAB, seed = 473) {
  const rng = rngOf(seed), T = [P2.pink, P2.lily, P2.lavender, P2.mushW];
  for (let k = 0; k < n; k++) {
    const a = rect.a0 + rng() * (rect.a1 - rect.a0), b = rect.b0 + rng() * (rect.b1 - rect.b0), x = (b - a) * Math.SQRT1_2, z = (-a - b) * Math.SQRT1_2;
    plant('petals', x, heightAB(a, b) + 0.03, z, rng() * TAU, 0.8 + 0.5 * rng(), mulC(T[Math.floor(rng() * T.length)], 0.85 + 0.2 * rng()));
  }
}

const TEMPLATES = { plume: () => tPlume(0), plume1: () => tPlume(1), gold: tGold, clover: tClover, speck: tSpeck, lavender: tLavender, lily: tLily, tallgrass: tTallGrass, reed: tReed, leafy: tLeafy, petals: tPetals };
/** Plant kinds that `plant()` accepts. */
export const PLANT_KINDS = Object.keys(TEMPLATES);

/** Build every queued kind as one InstancedMesh into `group`. Returns { kind: count }. */
export function buildPlants(group) {
  const out = {};
  for (const [kind, list] of Object.entries(LIST)) {
    if (!list.length || !TEMPLATES[kind]) continue;
    const mesh = instanced('plants:' + kind, TEMPLATES[kind](), list, MAT.plant);
    group.add(mesh); out[kind] = list.length;
    // r3-B: reeds and tall grass standing in the water get their reflection (every other tall-grass clump: triangles)
    if (kind === 'reed' || kind === 'tallgrass') {
      const wet = list.filter((it, i) => it.y <= LAY.water + 0.02 && (kind === 'reed' || i % 2 === 0));
      if (wet.length) reflectPlants(group, kind, mesh.geometry, wet);
    }
  }
  autoLampPools(group);                                                          // r2-B: warm lamp pools (once per world)
  return out;
}
