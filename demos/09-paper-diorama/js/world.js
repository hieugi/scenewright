// The endless paper world: chunked WFC tiles (procedural wfc.md), what stands on each tile, the fold-up reveal
// (procedural variants.md §11, animation game-feel.md §4 hinge spring), and the walk field (gameplay
// movement-collision.md). Pieces are instanced per kind with one shared card material (light profile: few draw calls).
import * as THREE from 'three';
import { makeTileset, createWorld, hash2, mulberry32 } from './lib/wfc.js';
import { makeHinge, hingeRaise, hingeFold, hingeStep } from './lib/motion-feel.js';
import { rectUV, ROAD_WOB } from './prints.js';
import { FLORA, TILE_W, BIOMES } from './biomes.js';

export const T = 1.6;            // tile size (world units); the traveller is H = 0.5 tall
/** The camera looks along this yaw (round 4: ~22° off the grid so roads run as diagonal leading lines). Every upright
 *  card is kept within ±0.6 rad of facing it (never edge-on). */
export const CAM_YAW = 0.38;
export function faceCam(y) { let d = Math.atan2(Math.sin(y - CAM_YAW), Math.cos(y - CAM_YAW)); if (Math.abs(d) > Math.PI / 2) d -= Math.sign(d) * Math.PI; return CAM_YAW + Math.max(-0.6, Math.min(0.6, d)); }
/**
 * Round 4b: ONE size table, every kind as a ratio of the hero's height (papercraft worlds.md §8 "sizes against the
 * hero, by role", pushed toward toy readability as the user asked): the traveller is HERO_H tall to the hat tip.
 * Tallest common kind (trees) 2-2.6 H, buildings ~2 H to the ridge, low dressing 0.5-0.9 H, props 1.6-2x realistic,
 * creatures 0.35-0.65 H (camel 1.3 H). Edit sizes here only.
 */
export const HERO_H = 0.62;
export const RATIO = {
  // trees and tall plants
  tree: 2.1, tree2: 1.95, tree3: 1.8, tree4: 2.0, tree5: 2.5, pine4: 2.2, bush4: 0.55, pine: 2.35, pine2: 1.8, pine3: 2.6, birch: 2.05, snowpine: 2.35, snowpine2: 1.75,
  palm: 2.45, cactus: 1.6, cactus2: 0.75,
  // low dressing
  bush: 0.72, bush2: 0.7, bush3: 0.62, flowers: 0.5, flowers2: 0.48, rock: 0.52, rock2: 0.4, grass: 0.42, tuft: 0.34,
  mushroom: 0.32, mushroom2: 0.36, reeds: 0.55, fern: 0.52, snowbush: 0.62, snowrock: 0.5, scrub: 0.45, dune: 0.5, mesa: 0.85,
  // props (1.6-2x realistic)
  sign: 0.8, stump: 0.38, log: 0.42, bench: 0.5, lamp: 1.6, hive: 0.45, barrel: 0.5, fence: 0.45, hedge: 0.52, rail: 0.36,
  woodpile: 0.45, snowman: 0.95, sled: 0.4,
  // round 7 details (user: small decorative details that make the scene lively)
  haystack: 0.85, barrow: 0.5, mailbox: 0.75, well: 1.15, mill: 2.7, sails: 1.35, washline: 1.1, pots: 0.42, skis: 0.8, bunting: 1.05,
  // buildings: ridge height (the house mesh is scaled to it)
  house: 2.0,
  // creatures
  sheep: 0.62, fox: 0.52, hare: 0.4, duck: 0.36, bird: 0.26, camel: 1.3,
  // round 8b (user: "the small creatures on the road are too small; can't tell chickens from birds"): chickens, not wild birds
  hen: 0.4, rooster: 0.46,
  // round 9 (user: a tropical rainforest and a spring blossom wood): giants tower over the other trees (huge old trees),
  // understory 0.7-1.9 H, carpet 0.45 H; spring trees like the farm's, flower beds 0.42-0.5 H
  jgiant: 3.0, jtree: 2.3, jtree2: 2.5, treefern: 1.7, banana: 1.5, papaya: 1.9, monstera: 0.78, heliconia: 0.92, jflower: 0.7, jgrass: 0.45, jrock: 0.6, jstone: 0.24,
  cherry: 2.1, cherryw: 2.0, peach: 1.9, magnolia: 2.0, sprtree: 2.0, spbush: 0.72, spbush2: 0.66, tulips: 0.5, daisies: 0.42,
  // round 9 creatures: perched birds and owls, frogs, rabbits, lambs, songbirds; bats and bees fly (life.js, waterlife.js)
  parrot: 0.44, toucan: 0.42, frog: 0.24, owl: 0.44, rabbit: 0.38, songbird: 0.28, lamb: 0.44, duckling: 0.2, batFlight: 0.32, bee: 0.08,
  // flying birds: WINGSPAN in hero heights (round 5, user: flocks too big next to the hero; they fly ~3 H up, nearer the
  // camera, so they read ~20 % larger on screen than at the hero's depth)
  birdFlight: 0.3,
};
export const hOf = (k) => RATIO[k] * HERO_H;
const HOUSE_K = (RATIO.house * HERO_H) / 1.04;   // house height scale (its ridge was 1.04 units)
const HOUSE_KW = 1.06;                            // footprint grows less, so the yard dressing still fits the tile
const POND_R = 0.3;              // pond water radius (tile units); the bank print reaches ~0.38
const TILES = [
  { id: 'meadow', sockets: ['g', 'g', 'g', 'g'], weight: 3 },
  { id: 'forest', sockets: ['g', 'g', 'g', 'g'], weight: 2 },
  { id: 'river', sockets: ['r', 'g', 'r', 'g'], connector: true },
  { id: 'river_bend', sockets: ['r', 'r', 'g', 'g'], connector: true },
  { id: 'road', sockets: ['d', 'g', 'd', 'g'], connector: true },
  { id: 'road_bend', sockets: ['d', 'd', 'g', 'g'], connector: true },
  { id: 'road_t', sockets: ['d', 'd', 'd', 'g'], connector: true },
  { id: 'road_cross', sockets: ['d', 'd', 'd', 'd'], connector: true },
  { id: 'road_end', sockets: ['d', 'g', 'g', 'g'], connector: true },
  { id: 'bridge', sockets: ['r', 'd', 'r', 'd'], connector: true },
  { id: 'road_lane', sockets: ['d', 'l', 'd', 'g'], weight: 0.8 },
  { id: 'lane', sockets: ['l', 'g', 'l', 'g'], weight: 0.5 },
  { id: 'lane_bend', sockets: ['l', 'l', 'g', 'g'], weight: 0.3 },
  { id: 'house', sockets: ['l', 'g', 'g', 'g'], weight: 1.2 },
  { id: 'pond', sockets: ['g', 'g', 'g', 'g'], weight: 0.55 },
];
// round 9: the rainforest draws its roads as narrow trails and its rivers as streams (biome-aware decals, spawnTile)
const JGROUND = { road: 'g_trail', road_bend: 'g_trail_bend', road_t: 'g_trail_t', road_cross: 'g_trail_cross', road_end: 'g_trail_end', road_lane: 'g_trail_t', house: 'g_trail_end', river: 'g_stream', river_bend: 'g_stream_bend', bridge: 'g_stream' };
const GROUND = { river: 'g_river', river_bend: 'g_river_bend', road: 'g_road', road_bend: 'g_road_bend', road_t: 'g_road_t', road_cross: 'g_road_cross', road_end: 'g_road_end', bridge: 'g_bridge', road_lane: 'g_road_lane', lane: 'g_lane', lane_bend: 'g_lane_bend', house: 'g_house' };
const WATER = { river: [[[0.5, 0], [0.5, 1]]], river_bend: [[[0.5, 0], [0.5, 0.5], [1, 0.5]]], bridge: [[[0.5, 0], [0.5, 1]]] };

// ---------------------------------------------------------------- geometry builders (atlas UVs baked in, aGlow attr)
class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.g = []; this.i = []; }
  quad(a, b, c, d, nrm, r, glow = 0, flipU = false) {      // a b c d: bl br tr tl
    const k = this.p.length / 3;
    for (const v of [a, b, c, d]) this.p.push(...v);
    for (let j = 0; j < 4; j++) { this.n.push(...nrm); this.g.push(glow); }
    const [u0, u1] = flipU ? [r.u1, r.u0] : [r.u0, r.u1];
    this.uv.push(u0, r.v0, u1, r.v0, u1, r.v1, u0, r.v1);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a, b, c, nrm, uvs, glow = 0) { const k = this.p.length / 3; for (const v of [a, b, c]) this.p.push(...v); for (let j = 0; j < 3; j++) { this.n.push(...nrm); this.g.push(glow); } this.uv.push(...uvs); this.i.push(k, k + 1, k + 2); }
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.g, 1));
    geo.setIndex(this.i); geo.computeBoundingSphere(); return geo;
  }
}
/**
 * Upright card, base on y = 0, facing +z, width from the print's aspect. `core`: a second copy of the silhouette just
 * behind, shifted toward the lit upper-left (aGlow = -1, drawn as shaded card core), so the card's thickness shows as a
 * thin strip on the lit side only (papercraft look.md: chunky card, visible stock; never an even pale rim).
 */
function cardGeo(name, h, cross = false, core = true) {
  const r = rectUV(name), w = h * r.aspect, b = new GeoBuilder();
  b.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], [0, 0, 1], r);
  if (core) { const t = Math.max(0.005, h * 0.014), d = -Math.max(0.005, h * 0.012) * 2.2; b.quad([-w / 2 - t, 0, d], [w / 2 - t, 0, d], [w / 2 - t, h + t, d], [-w / 2 - t, h + t, d], [0, 0, 1], r, -1); }   // round 6: core shifted to the lit upper-left
  if (cross) { const c = Math.cos(1.2), s = Math.sin(1.2); b.quad([-w / 2 * c, 0, -w / 2 * s], [w / 2 * c, 0, w / 2 * s], [w / 2 * c, h, w / 2 * s], [-w / 2 * c, h, -w / 2 * s], [-s, 0, c], r); }
  return b.build();
}
const HOUSE_PRINTS = { house: ['wallF', 'wallS', 'roof'], house_snow: ['wallF', 'wallS', 'roof_snow'], house_adobe: ['wall_adobe', 'wallS_adobe', 'roof_adobe'] };
function houseGeo(variant = 'house') {
  const [pf, ps, pr] = HOUSE_PRINTS[variant];
  const k = HOUSE_K, W = 1.15 * HOUSE_KW, D = 0.72 * HOUSE_KW, Hh = 0.62 * k, R = 0.42 * k, b = new GeoBuilder(), f = rectUV(pf), s = rectUV(ps), rf = rectUV(pr);
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
  b.quad([x0, 0, z1], [x1, 0, z1], [x1, Hh, z1], [x0, Hh, z1], [0, 0, 1], f, 1);
  b.quad([x1, 0, z0], [x0, 0, z0], [x0, Hh, z0], [x1, Hh, z0], [0, 0, -1], f, 1);
  b.quad([x1, 0, z1], [x1, 0, z0], [x1, Hh, z0], [x1, Hh, z1], [1, 0, 0], s, 1);
  b.quad([x0, 0, z0], [x0, 0, z1], [x0, Hh, z1], [x0, Hh, z0], [-1, 0, 0], s, 1);
  const o = 0.06, ny = D / 2 / Math.hypot(D / 2, R), nz = R / Math.hypot(D / 2, R);
  b.quad([x0 - o, Hh - 0.02, z1 + o], [x1 + o, Hh - 0.02, z1 + o], [x1 + o, Hh + R, 0], [x0 - o, Hh + R, 0], [0, ny, nz], rf);
  b.quad([x1 + o, Hh - 0.02, z0 - o], [x0 - o, Hh - 0.02, z0 - o], [x0 - o, Hh + R, 0], [x1 + o, Hh + R, 0], [0, ny, -nz], rf);
  const su = (s.u0 + s.u1) / 2;
  b.tri([x1, Hh, z1], [x1, Hh, z0], [x1, Hh + R, 0], [1, 0, 0], [s.u0, s.v0, s.u1, s.v0, su, s.v1]);
  b.tri([x0, Hh, z0], [x0, Hh, z1], [x0, Hh + R, 0], [-1, 0, 0], [s.u0, s.v0, s.u1, s.v0, su, s.v1]);
  const ch = rectUV('chimney'), cx0 = x1 - 0.34 * HOUSE_KW, cx1 = x1 - 0.2 * HOUSE_KW, cz0 = 0.04 * HOUSE_KW, cz1 = 0.18 * HOUSE_KW, cy0 = Hh + R * 0.45, cy1 = Hh + R + 0.14 * k;   // chimney on the front slope
  b.quad([cx0, cy0, cz1], [cx1, cy0, cz1], [cx1, cy1, cz1], [cx0, cy1, cz1], [0, 0, 1], ch);
  b.quad([cx1, cy0, cz1], [cx1, cy0, cz0], [cx1, cy1, cz0], [cx1, cy1, cz1], [1, 0, 0], ch);
  b.quad([cx0, cy1, cz1], [cx1, cy1, cz1], [cx1, cy1, cz0], [cx0, cy1, cz0], [0, 1, 0], { ...ch, v0: ch.v1 - 0.01 });
  return b.build();
}
const ROAD_TINT = [[1, 1, 1], [0.92, 0.9, 0.84], [1.12, 1.14, 1.2], [1.06, 0.95, 0.8], [1, 1, 1], [1.04, 1.02, 0.96]];   // farm, pine, snow, desert, rainforest (trail prints), spring paths
function deckGeo() {   // bridge deck: a flat box across the river (x span), thickness shows as a cut side
  const L = T * 1.02, Wd = 0.5, th = 0.06, y = 0.07, b = new GeoBuilder(), r = rectUV('deck'), side = rectUV('wallS');
  b.quad([-L / 2, y, Wd / 2], [L / 2, y, Wd / 2], [L / 2, y, -Wd / 2], [-L / 2, y, -Wd / 2], [0, 1, 0], r);
  b.quad([-L / 2, y - th, Wd / 2], [L / 2, y - th, Wd / 2], [L / 2, y, Wd / 2], [-L / 2, y, Wd / 2], [0, 0, 1], { ...r, v0: r.v0, v1: r.v0 + 0.004 });
  return b.build();
}

// ---------------------------------------------------------------- instanced sets
class PieceSet {
  constructor(geo, mat, cap) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.free = []; this.top = 0; this.cap = cap;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  }
  sx = 1; sy = 1; sz = 1; live = 0;
  tint(i, r, g, b) { this.mesh.instanceColor.setXYZ(i, r, g, b); this.mesh.instanceColor.needsUpdate = true; }
  alloc() { const i = this.free.length ? this.free.pop() : this.top < this.cap ? this.top++ : -1; if (i >= 0) { this.mesh.count = Math.max(this.mesh.count, i + 1); this.live++; } return i; }
  release(i) { this.set(i, ZERO); this.free.push(i); if (--this.live === 0) { this.free.length = 0; this.top = 0; this.mesh.count = 0; } }   // an empty set costs no draw call
  set(i, m) { this.mesh.setMatrixAt(i, m); this.mesh.instanceMatrix.needsUpdate = true; }
  flush() {}
}
/**
 * One instanced mesh for MANY kinds of card (round 4): a unit card whose print comes from a per-instance atlas rect
 * (aRect) and whose size comes from the instance scale, so 40+ kinds over four biomes cost 2 draw calls (+ shadow pass)
 * instead of one per kind (papertrails draws all its animals this way). Only the changed index range is uploaded.
 */
class CardBatch {
  constructor(geo, mat, depthMat, cap, shadow = true) {
    this.rect = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.glow = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.rect.setUsage(THREE.DynamicDrawUsage); this.glow.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRect', this.rect); geo.setAttribute('aGlowI', this.glow);
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true;
    if (depthMat) m.customDepthMaterial = depthMat;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.free = []; this.top = 0; this.live = 0; this.cap = cap; this.lo = Infinity; this.hi = -1;
  }
  mark(i) { if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; }
  alloc(r, glow = 0) { const i = this.free.length ? this.free.pop() : this.top < this.cap ? this.top++ : -1; if (i < 0) return -1; this.rect.setXYZW(i, r.u0, r.v0, r.u1, r.v1); this.glow.setX(i, glow); this.mesh.instanceColor.setXYZ(i, 1, 1, 1); this.live++; this.mark(i); return i; }
  release(i) { this.mesh.setMatrixAt(i, ZERO); this.free.push(i); this.mark(i); if (--this.live === 0) { this.free.length = 0; this.top = 0; } }
  set(i, m) { this.mesh.setMatrixAt(i, m); this.mark(i); }
  tint(i, r, g, b) { this.mesh.instanceColor.setXYZ(i, r, g, b); this.mark(i); }
  flush() {
    this.mesh.count = this.top; if (this.hi < 0) return;
    const n = this.hi - this.lo + 1;
    for (const [a, k] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor, 3], [this.rect, 4], [this.glow, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * k, n * k); a.needsUpdate = true; }
    this.lo = Infinity; this.hi = -1;
  }
}
function unitCardGeo(cross) {     // front card, the card-core copy behind it (aGlow -1), optionally the slotted cross card
  // round 6 (critics r5: "a thin white glow round the cards reads as stickers"): the copy behind is the same silhouette
  // shifted toward the lit upper-left by ~1.4 % of the card, so the card's core shows as a thin, shaded strip on the lit
  // side only (a real edge, darker than the lit print), never an even pale outline
  const b = new GeoBuilder(), r = { u0: 0, v0: 0, u1: 1, v1: 1 }, o = 0.014, d = -0.0264;
  b.quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], [0, 0, 1], r);
  b.quad([-0.5 - o, 0, d], [0.5 - o, 0, d], [0.5 - o, 1 + o, d], [-0.5 - o, 1 + o, d], [0, 0, 1], r, -1);
  if (cross) { const c = Math.cos(1.2), sn = Math.sin(1.2); b.quad([-0.5 * c, 0, -0.5 * sn], [0.5 * c, 0, 0.5 * sn], [0.5 * c, 1, 0.5 * sn], [-0.5 * c, 1, -0.5 * sn], [-sn, 0, c], r); }
  return b.build();
}
function unitDecalGeo() { const b = new GeoBuilder(); b.quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], [0, 1, 0], { u0: 0, v0: 0, u1: 1, v1: 1 }); return b.build(); }
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export { cardGeo as card, GeoBuilder, houseGeo };
export function createPaperWorld({ seed, cardMat, batchMat, depthMat, scene, biomes, decalMat = batchMat }) {
  const ROADS = new Set(['road', 'road_bend', 'road_t', 'road_x', 'road_lane']), lampCache = new Map();   // round 8b: sparse street lamps (keepsLamp)
  const ts = makeTileset(TILES);
  const wfc = createWorld({
    seed, tileset: ts, size: 8, edgeSocket: 'g', freeSockets: ['g', 'l'], fillTile: 'meadow',
    channels: [{ socket: 'r', kind: 'pairs', spacing: 1.6 }, { socket: 'd', kind: 'tree', extra: 0.2 }],   // round 4: rivers closer (critics: water in more frames)
    affinity: { forest: { forest: 2.6 }, house: { house: 1.6 } },
    weight: (wx, wz, op) => { const t = TILE_W[op.id]; if (!t) return 1; const w = biomes.weights(wx + 0.5, wz + 0.5); let v = 0; for (let b = 0; b < t.length; b++) v += w[b] * t[b]; return v; },   // biome soft rules (wfc.md §6), six biomes since round 9
  });
  // top-view footprint of every upright card kind: half-width and whether it is a slotted cross (card-intersection check)
  const CARD = {};
  const flatB = new CardBatch(unitCardGeo(false), batchMat, depthMat, 16000), crossB = new CardBatch(unitCardGeo(true), batchMat, depthMat, 4000);
  const decalB = new CardBatch(unitDecalGeo(), decalMat, null, 900, false); decalB.mesh.renderOrder = -1;
  for (const b of [flatB, crossB, decalB]) scene.add(b.mesh);
  const card = (name, h, cross = false, kind = name, glow = 0) => {
    const r = rectUV(name), w = h * r.aspect, B = cross ? crossB : flatB; CARD[kind] = { hw: w / 2, cross };
    // round 7: mirrored cards flip their atlas rect (u0 <-> u1), not their scale, so the card-core copy behind stays on the
    // lit side (a negative x scale moved it to the shadow side)
    return { alloc: (mirror = false) => B.alloc(mirror ? { ...r, u0: r.u1, u1: r.u0 } : r, glow), release: (i) => B.release(i), set: (i, m) => B.set(i, m), tint: (i, a, b, c) => B.tint(i, a, b, c), sx: w, sy: h, sz: cross ? w : h };
  };
  const sets = {
    tree: card('tree', hOf('tree'), true), tree2: card('tree2', hOf('tree2'), true), tree3: card('tree3', hOf('tree3'), true), tree4: card('tree4', hOf('tree4'), true), tree5: card('tree5', hOf('tree5'), true), pine4: card('pine4', hOf('pine4'), true), bush4: card('bush4', hOf('bush4')), pine: card('pine', hOf('pine'), true), pine2: card('pine2', hOf('pine2'), true),
    bush: card('bush', hOf('bush')), bush2: card('bush2', hOf('bush2')), bush3: card('bush3', hOf('bush3')), flowers: card('flowers', hOf('flowers')), flowers2: card('flowers2', hOf('flowers2')),
    rock: card('rock', hOf('rock')), rock2: card('rock2', hOf('rock2')), grass: card('grass', hOf('grass')), tuft: card('tuft', hOf('tuft')), mushroom: card('mushroom', hOf('mushroom')),
    reeds: card('reeds', hOf('reeds')), sign: card('sign', hOf('sign')), stump: card('stump', hOf('stump')), log: card('log', hOf('log')), bench: card('bench', hOf('bench')),
    lamp: card('lamp', hOf('lamp'), false, 'lamp', 1), hive: card('hive', hOf('hive')), barrel: card('barrel', hOf('barrel')),
    fence: card('fence', hOf('fence')), hedge: card('hedge', hOf('hedge')), rail: card('fence', hOf('rail'), false, 'rail'),
    // round 4: biome kinds
    pine3: card('pine3', hOf('pine3'), true), birch: card('birch', hOf('birch'), true), fern: card('fern', hOf('fern')), mushroom2: card('mushroom2', hOf('mushroom2')), woodpile: card('woodpile', hOf('woodpile')),
    snowpine: card('snowpine', hOf('snowpine'), true), snowpine2: card('snowpine2', hOf('snowpine2'), true), snowbush: card('snowbush', hOf('snowbush')), snowrock: card('snowrock', hOf('snowrock')), snowman: card('snowman', hOf('snowman')), sled: card('sled', hOf('sled')),
    haystack: card('haystack', hOf('haystack')), barrow: card('barrow', hOf('barrow')), mailbox: card('mailbox', hOf('mailbox')), well: card('well', hOf('well')),
    mill: card('mill', hOf('mill')), sails: card('sails', hOf('sails')), washline: card('washline', hOf('washline')), pots: card('pots', hOf('pots')), skis: card('skis', hOf('skis')), bunting: card('bunting', hOf('bunting')),
    cactus: card('cactus', hOf('cactus'), true), cactus2: card('cactus2', hOf('cactus2')), palm: card('palm', hOf('palm'), true), mesa: card('mesa', hOf('mesa')), scrub: card('scrub', hOf('scrub')), dune: card('dune', hOf('dune')),
    // round 9: rainforest and spring wood kinds (slotted crosses for the trees)
    jgiant: card('jgiant', hOf('jgiant'), true), jtree: card('jtree', hOf('jtree'), true), jtree2: card('jtree2', hOf('jtree2'), true), treefern: card('treefern', hOf('treefern'), true),
    banana: card('banana', hOf('banana'), true), papaya: card('papaya', hOf('papaya'), true), monstera: card('monstera', hOf('monstera')), heliconia: card('heliconia', hOf('heliconia')),
    jflower: card('jflower', hOf('jflower')), jgrass: card('jgrass', hOf('jgrass')), jrock: card('jrock', hOf('jrock')), jstone: card('jstone', hOf('jstone')), jfern: card('fern', hOf('fern') * 1.15, false, 'jfern'),
    cherry: card('cherry', hOf('cherry'), true), cherryw: card('cherryw', hOf('cherryw'), true), peach: card('peach', hOf('peach'), true), magnolia: card('magnolia', hOf('magnolia'), true), sprtree: card('sprtree', hOf('sprtree'), true),
    spbush: card('spbush', hOf('spbush')), spbush2: card('spbush2', hOf('spbush2')), tulips: card('tulips', hOf('tulips')), daisies: card('daisies', hOf('daisies')),
    house: new PieceSet(houseGeo('house'), cardMat, 90), house_snow: new PieceSet(houseGeo('house_snow'), cardMat, 60), house_adobe: new PieceSet(houseGeo('house_adobe'), cardMat, 60),
    deck: new PieceSet(deckGeo(), cardMat, 40),
  };
  for (const k of ['house', 'house_snow', 'house_adobe', 'deck']) scene.add(sets[k].mesh);
  // ground prints: one decal batch for every print (shares the card shader), flat on the page
  const decalSet = (name) => { const r = rectUV(name); return { alloc: (code = 0) => decalB.alloc(r, code), release: (i) => decalB.release(i), set: (i, m) => decalB.set(i, m), tint: (i, a, b, c) => decalB.tint(i, a, b, c) }; };
  const decals = {}; for (const name of [...new Set([...Object.values(GROUND), ...Object.values(JGROUND)]), 'g_pond', 'g_pond_ice', 'g_oasis']) decals[name] = decalSet(name);
  const batches = [flatB, crossB, decalB];

  const tiles = new Map();           // "wx,wz" -> tile state
  const key = (wx, wz) => wx + ',' + wz;
  const stats = { spawned: 0, rises: 0, folds: 0, maxActive: 0 };

  /** Local tile coords (0..1, y down = +z, unrotated art) of a world point inside tile (wx, wz). */
  function toLocal(x, z, wx, wz, rot) {
    const dx = x / T - wx - 0.5, dz = z / T - wz - 0.5, a = rot * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    // world offset is the art rotated clockwise by rot: undo it
    return [dx * c + dz * s + 0.5, -dx * s + dz * c + 0.5];
  }
  function toWorld(lx, lz, wx, wz, rot) {
    const dx = lx - 0.5, dz = lz - 0.5, a = -rot * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    return [(wx + 0.5 + dx * c + dz * s) * T, (wz + 0.5 - dx * s + dz * c) * T];
  }

  // round 6 (critics r5: "a regular grid layout reads as a game map"): a slow seeded field over ~3 tiles decides where
  // trees drift across meadows in clumps, so woods and clearings run across tile borders instead of per tile
  const hv = (ix, iz) => hash2(ix, iz, seed + 911) / 4294967296;
  function drift(x, z) { const s = 1 / 3.2, gx = x * s, gz = z * s, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    return (hv(ix, iz) * (1 - ux) + hv(ix + 1, iz) * ux) * (1 - uz) + (hv(ix, iz + 1) * (1 - ux) + hv(ix + 1, iz + 1) * ux) * uz; }
  function rawContents(wx, wz) {
    const { id: wid, rot } = wfc.tileAt(wx, wz), rnd = mulberry32(hash2(wx, wz, seed + 77)), P = [], spawns = [];
    const r8 = mulberry32(hash2(wx, wz, seed + 808));   // round 8 features draw from their own stream, so older placements do not move (scene-assembly.md §7)
    const tb = biomes.at(wx + 0.5, wz + 0.5), FB = FLORA[tb];
    // round 9 (user: "the rainforest has no houses and no street lamps; streams but no ponds"): a pond tile that lands in
    // the rainforest grows over as forest; a house tile becomes a glade at the end of its trail
    const id = tb === 4 && wid === 'pond' ? 'forest' : wid, glade = tb === 4 && wid === 'house';
    const r9 = mulberry32(hash2(wx, wz, seed + 909));   // round 9 features draw from their own stream (scene-assembly.md §7)
    // round 8b: chickens on farmland and snowy-village roads and lanes (white or russet hens, a rooster now and then);
    // the wild ground birds are gone (the user could not tell what they were); no extra draws from the tile's stream
    const pushHens = () => { if (tb !== 0 && tb !== 2) return; /* round 9: the spring wood has lambs and rabbits instead (fewer creature meshes) */ spawns.push(hash2(wx, wz, 771) & 1 ? 'hen' : 'henb'); if (hash2(wx, wz, 772) % 4 === 0) spawns.push('rooster'); };
    const ALIGNED = new Set(['fence', 'rail']);
    const put = (kind, lx, lz, yaw = (rnd() - 0.5) * 0.5, s = 0.82 + rnd() * 0.4, block = 0) => {   // round 5: scale band 0.82-1.22
      if (!kind) return;
      const [x, z] = toWorld(lx, lz, wx, wz, rot);
      if (!kind.startsWith('house') && kind !== 'deck') yaw = ALIGNED.has(kind) ? faceCam(yaw) : faceCam(CAM_YAW + yaw);   // cards face the camera (never edge-on)
      P.push({ kind, x, z, yaw, s, block: block ? block * s : 0 });
    };
    // the biome of a piece is drawn by weight at its own position, so borders mix pieces instead of drawing a line
    const flora = (lx, lz) => { const [x, z] = toWorld(lx, lz, wx, wz, rot); return FLORA[biomes.sample(x / T, z / T, rnd())]; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const pickAt = (list, lx, lz) => pick(flora(lx, lz)[list]);
    const scatter = (n, list = 'low', pad = 0.12) => { for (let i = 0; i < n; i++) { const lx = pad + rnd() * (1 - 2 * pad), lz = pad + rnd() * (1 - 2 * pad); put(pickAt(list, lx, lz), lx, lz); if (P.length) P.at(-1).scat = true; } };
    // a group of 4-8 DIFFERENT pieces around an anchor (scene-assembly.md §6); marked scattered, so paths stay clear
    const cluster = (lx, lz, anchor, n = 4 + Math.floor(rnd() * 5), r = 0.16) => {
      if (anchor) { put(anchor, lx, lz); P.at(-1).scat = true; }
      const kinds = [...flora(lx, lz).fill].sort(() => rnd() - 0.5).slice(0, n);
      kinds.forEach((k, i) => { const a = (i / n) * Math.PI * 2 + rnd(), d = r * (0.45 + rnd() * 0.6); put(k, Math.min(0.96, Math.max(0.04, lx + Math.cos(a) * d)), Math.min(0.96, Math.max(0.04, lz + Math.sin(a) * d * 0.8)), undefined, 0.75 + rnd() * 0.45); P.at(-1).scat = true; });
    };
    // low pieces strung along both edges of a path running north-south in art space (rotated with the tile)
    const edges = (n, off = 0.3) => { for (let i = 0; i < n; i++) for (const sx of [-1, 1]) if (rnd() < 0.8) { const lz = (i + 0.2 + rnd() * 0.6) / n, wob = id === 'road' || id === 'lane' ? ROAD_WOB * Math.sin(2 * Math.PI * lz) * Math.sin(Math.PI * lz) : 0, lx = 0.5 - wob + sx * (off + rnd() * 0.08);   /* round 7: follow the bending road (prints.js samplePath) */ put(pickAt('low', lx, lz), lx, lz, undefined, 0.7 + rnd() * 0.35); } };
    if (id === 'meadow') {
      const k = 3 + Math.floor(rnd() * 2);   // round 5: denser meadows (critics r4: sparse, evenly scattered; flat 52 % vs 36 %)
      for (let i = 0; i < k; i++) { const lx = 0.2 + rnd() * 0.6, lz = 0.2 + rnd() * 0.6; cluster(lx, lz, pickAt('anchors', lx, lz)); }
      scatter(12 + Math.floor(rnd() * 6));
      // trees drift across meadows in clumps where the slow field is high (round 6), more in woods and snow
      const dr = drift(wx + 0.5, wz + 0.5) + (tb === 1 || tb === 2 ? 0.25 : 0);
      if (dr > 0.55) { const cx = 0.2 + rnd() * 0.6, cz = 0.2 + rnd() * 0.6, n = Math.floor((dr - 0.45) * 7); for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = 0.06 + rnd() * 0.16, lx = Math.min(0.92, Math.max(0.08, cx + Math.cos(a) * d)), lz = Math.min(0.92, Math.max(0.08, cz + Math.sin(a) * d)); put(pickAt('trees', lx, lz), lx, lz, (rnd() - 0.5) * 0.6, 0.75 + rnd() * 0.4, 0.13); } }
      if (rnd() < 0.18) spawns.push(FB.creature); if (rnd() < 0.1) spawns.push('scrap');
      // round 7: haystacks in farm meadows, now and then a windmill whose sails turn
      if (tb === 0 && rnd() < 0.35) put('haystack', 0.2 + rnd() * 0.6, 0.2 + rnd() * 0.6);
      if (tb === 0 && rnd() < 0.09) put('mill', 0.5, 0.5, 0, 1, 0.12);
      // round 9: spring meadows carry flower fields (tulips and daisies in drifts, more flower beds than anywhere else);
      // rainforest clearings fill back in with trees and understory
      if (tb === 5) { const fx = 0.25 + r9() * 0.5, fz = 0.25 + r9() * 0.5; for (let i = 0; i < 6 + Math.floor(r9() * 4); i++) { const a = r9() * 6.283, d = 0.05 + r9() * 0.16; put(r9() < 0.55 ? 'tulips' : 'daisies', Math.min(0.92, Math.max(0.08, fx + Math.cos(a) * d)), Math.min(0.92, Math.max(0.08, fz + Math.sin(a) * d)), undefined, 0.8 + r9() * 0.35); P.at(-1).scat = true; } if (r9() < 0.15) spawns.push('rabbit'); }
      if (tb === 4) { for (let i = 0; i < 3; i++) { const lx = 0.15 + r9() * 0.7, lz = 0.15 + r9() * 0.7; put(pickAt('trees', lx, lz), lx, lz, (r9() - 0.5) * 0.6, 0.8 + r9() * 0.35, 0.13); } if (r9() < 0.4) spawns.push(r9() < 0.5 ? 'parrot' : 'toucan'); spawns.push('owl'); }
    }
    else if (id === 'forest') {
      // round 6: trees in one or two clumps with a clearing, not spread evenly over the tile
      const clumps = rnd() < 0.55 ? 2 : 1, n = 4 + Math.floor(rnd() * 3);
      const C = Array.from({ length: clumps }, () => [0.22 + rnd() * 0.56, 0.22 + rnd() * 0.56]);
      for (let i = 0; i < n; i++) { const [cx, cz] = C[i % clumps], a = rnd() * 6.283, d = 0.04 + rnd() * 0.2, lx = Math.min(0.92, Math.max(0.08, cx + Math.cos(a) * d)), lz = Math.min(0.92, Math.max(0.08, cz + Math.sin(a) * d)); put(pickAt('trees', lx, lz), lx, lz, (rnd() - 0.5) * 0.6, 0.78 + rnd() * 0.44, 0.13); }
      cluster(0.3 + rnd() * 0.4, 0.3 + rnd() * 0.4, null, 5, 0.22); scatter(4 + Math.floor(rnd() * 3));
      if (rnd() < 0.14) spawns.push(tb === 0 || tb === 1 ? 'fox' : FB.creature); if (rnd() < 0.08) spawns.push('scrap');
      // round 9: the rainforest is dense: a giant in many forest tiles, more understory and carpet; perched parrots and
      // toucans by day, owls by night (they sit on the tallest trees, actors.js); frogs on the forest floor
      if (tb === 4) { if (r9() < 0.6) put('jgiant', 0.3 + r9() * 0.4, 0.3 + r9() * 0.4, (r9() - 0.5) * 0.4, 0.85 + r9() * 0.25, 0.18); cluster(0.2 + r9() * 0.6, 0.2 + r9() * 0.6, pickAt('anchors', 0.5, 0.5), 5, 0.2); scatter(6, 'low');
        if (r9() < 0.45) spawns.push(r9() < 0.55 ? 'parrot' : 'toucan'); if (r9() < 0.5) spawns.push('owl'); if (r9() < 0.18) spawns.push('frog'); }
      if (tb === 5) { if (r9() < 0.35) spawns.push('songbird'); if (r9() < 0.15) spawns.push('rabbit'); }
    } else if (id === 'pond') {
      // a round pond in the middle (wadeable since round 4b); a ring of pieces on the bank; ducks (farm, pine, oasis), hares on ice
      const ring = tb === 3 ? ['palm', 'palm', 'scrub', 'cactus2', 'rock2', 'dune'] : tb === 2 ? ['snowbush', 'snowrock', 'snowpine2', 'snowman', 'sled'] : tb === 5 ? ['reeds', 'reeds', 'spbush', 'tulips', 'daisies', 'spbush2', 'rock'] : ['reeds', 'reeds', 'reeds', 'bush', 'flowers2', 'rock', tb === 1 ? 'fern' : 'tuft'];
      const n = 7 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd() * 0.4, d = POND_R + 0.08 + rnd() * 0.06; put(pick(ring), 0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d * 0.95, undefined, 0.75 + rnd() * 0.35, ring.includes('palm') && i % 3 === 0 ? 0.08 : 0); }
      cluster(rnd() < 0.5 ? 0.12 : 0.88, rnd() < 0.5 ? 0.12 : 0.88, null, 4, 0.08);
      if (tb === 5 && r9() < 0.6) put(r9() < 0.6 ? 'cherry' : 'cherryw', r9() < 0.5 ? 0.14 : 0.86, 0.14 + r9() * 0.2, undefined, 0.9, 0.13);   // round 9: a blossom tree leaning over the spring pond (petals fall on the water)
      if (tb === 0 || tb === 1 || tb === 5) { const a0 = r8() * 6.283; for (let k = 0; k < 3; k++) { const a = a0 + (r8() - 0.5) * 0.6, d = POND_R - 0.04 - r8() * 0.04; put('reeds', 0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d * 0.95, (r8() - 0.5) * 0.5, 0.7 + r8() * 0.3); } }   // round 8: a reed clump in the shallows
      spawns.push(tb === 2 ? 'hare' : 'ducks'); if (tb === 3 && rnd() < 0.5) spawns.push('camel');
    } else if (WATER[id]) {
      const bank = tb === 2 ? ['snowrock', 'snowbush'] : tb === 3 ? ['scrub', 'palm', 'rock2'] : tb === 4 ? ['jgrass', 'heliconia', 'treefern', 'jfern', 'monstera'] : tb === 5 ? ['reeds', 'spbush', 'daisies'] : ['reeds', 'reeds'];
      if (id === 'bridge') { const [x, z] = toWorld(0.5, 0.5, wx, wz, rot); P.push({ kind: 'deck', x, z, yaw: -rot * Math.PI / 2, s: 1, flat: true }); put('rail', 0.5, 0.36, -rot * Math.PI / 2 + Math.PI / 2 - Math.PI / 2, 1); put('rail', 0.5, 0.64, -rot * Math.PI / 2, 1); }
      else { put(pick(bank), 0.2, 0.25 + rnd() * 0.5); if (rnd() < 0.6) put(pick(bank), 0.8, 0.25 + rnd() * 0.5); edges(3, 0.36);
        // round 8 (user: "now and then reed clumps along the banks; clumps standing in the water reflect"): a clump at the
        // water's edge on some river tiles, 2-3 reed cards close together (not in snow)
        // round 9: stones stand in the rainforest streams (narrow water, ~0.12 of the tile each side of the line)
        if (tb === 4) { for (let k = 0; k < 2 + Math.floor(r9() * 3); k++) put('jstone', 0.5 + (r9() - 0.5) * 0.14, 0.12 + r9() * 0.76, undefined, 0.7 + r9() * 0.5); if (r9() < 0.2) spawns.push('frog'); }
        if (tb !== 2 && tb !== 4 && id === 'river' && r8() < 0.45) { const sx = r8() < 0.5 ? -1 : 1, lz = 0.2 + r8() * 0.6; for (let k = 0; k < 2 + Math.floor(r8() * 2); k++) put('reeds', 0.5 + sx * (0.13 + r8() * 0.05), Math.min(0.92, lz + (r8() - 0.5) * 0.14), (r8() - 0.5) * 0.5, 0.7 + r8() * 0.35); } cluster(rnd() < 0.5 ? 0.12 : 0.88, 0.5, tb === 3 ? 'mesa' : tb === 4 ? 'jrock' : 'rock', 4, 0.1); if (rnd() < 0.24 && tb !== 2 && tb !== 4) spawns.push('rivduck'); }
    } else if (glade) {
      // round 9: a rainforest glade where a cottage would stand: a giant over a ring of heliconia, flowers and ferns
      put('jgiant', 0.5 + (r9() - 0.5) * 0.1, 0.62, (r9() - 0.5) * 0.4, 0.95, 0.18); cluster(0.2, 0.3, 'heliconia', 5, 0.12); cluster(0.8, 0.3, 'jflower', 5, 0.12); scatter(6, 'low');
      spawns.push(r9() < 0.5 ? 'parrot' : 'toucan', 'owl');
    } else if (id === 'house') {
      // round 6: cottages off the grid: offset in their lot and turned up to ~13° (the box follows), yard pieces jittered
      const hx = 0.5 + (rnd() - 0.5) * 0.12, hz = 0.64 + (rnd() - 0.5) * 0.08, hy = -rot * Math.PI / 2 + (rnd() - 0.5) * 0.45;
      const [x, z] = toWorld(hx, hz, wx, wz, rot); P.push({ kind: FB.house, x, z, yaw: hy, s: 1, box: { hw: 0.62 * HOUSE_KW, hd: 0.4 * HOUSE_KW, yaw: hy } });
      const yard = tb === 2 ? ['snowman', 'sled', 'woodpile', 'skis'] : tb === 3 ? ['barrel', 'pots', 'scrub', 'pots'] : tb === 1 ? ['woodpile', 'bench', 'barrel', 'barrow'] : tb === 5 ? ['bench', 'hive', 'well', 'tulips', 'barrow'] : ['bench', 'barrel', 'hive', 'barrow', 'well'];
      const j = () => (rnd() - 0.5) * 0.1;
      put(pickAt('low', 0.18, 0.3), 0.18 + j(), 0.3 + j()); if (rnd() < 0.7) put(pickAt('fill', 0.85, 0.35), 0.85 + j(), 0.35 + j()); put(pickAt('low', 0.15, 0.85), 0.15 + j(), 0.85 + j()); put('fence', 0.5 + j(), 0.97, -rot * Math.PI / 2 + j() * 2, 1);
      j(); j(); put(pick(yard), 0.74 + j(), 0.3 + j());   // round 8 (user: "street lamps stand beside the roads, not around the houses"): no yard lamp; the two draws are kept so the yard does not move
      // round 7 details: a mailbox by the lane, a washing line or bunting in many yards (they flutter), pots by adobe doors
      if (tb !== 3) put('mailbox', 0.6 + j() * 0.5, 0.12 + j() * 0.4); else put('pots', 0.62 + j() * 0.5, 0.86 + j() * 0.3);
      if (tb === 5) { put(r9() < 0.5 ? 'cherry' : r9() < 0.5 ? 'peach' : 'magnolia', r9() < 0.5 ? 0.12 : 0.88, 0.42 + r9() * 0.12, undefined, 0.85, 0.13); if (r9() < 0.35) spawns.push('songbird'); }   // round 9: a blossom tree in every spring yard
      if ((tb <= 1 || tb === 5) && rnd() < 0.55) put('washline', 0.3 + j(), 0.16 + j() * 0.5, (rnd() - 0.5) * 0.3); else if (tb === 0 && rnd() < 0.3) put('bunting', 0.3 + j(), 0.16 + j() * 0.5, (rnd() - 0.5) * 0.3); else if (tb === 2 && rnd() < 0.5) put('skis', 0.28 + j(), 0.2 + j()); put(pickAt('low', 0.12, 0.6), 0.12, 0.6); put(pickAt('fill', 0.88, 0.62), 0.88, 0.62); cluster(0.15, 0.15, pickAt('anchors', 0.15, 0.15), 4, 0.1); cluster(0.85, 0.12, null, 4, 0.1);
    } else if (id.startsWith('lane') || id === 'road_lane') {
      if (id === 'road_lane' && tb !== 1 && tb !== 4) { let village = false; for (let dz = -2; dz <= 2 && !village; dz++) for (let dx = -2; dx <= 2; dx++) if (wfc.tileAt(wx + dx, wz + dz).id === 'house') { village = true; break; }
        if (village && r8() < 0.9 && keepsLamp(wx, wz)) { const lz = 0.3, wob = ROAD_WOB * Math.sin(2 * Math.PI * lz) * Math.sin(Math.PI * lz); put('lamp', 0.5 - wob - 0.25, lz, 0, 1); P.at(-1).street = true; } }   // round 8: the road's west verge, away from the lane
      const hedge = tb === 2 || tb === 3 ? 'fence' : 'hedge'; put(hedge, 0.2, 0.3, 0.35, 0.7, 0); put(hedge, 0.22, 0.72, -0.3, 0.7, 0); if (rnd() < 0.5) put(pickAt('low', 0.8, 0.3), 0.8, 0.3); edges(3, 0.2); cluster(0.82, 0.75, pickAt('anchors', 0.82, 0.75), 4, 0.1); if (rnd() < 0.2) pushHens(); }
    else if (id.startsWith('road')) { if (rnd() < 0.22) put('sign', 0.82, 0.2, 0, 1, 0.06);
      // round 8 (user: "along the roads in places with houses, more street lamps that light at night"): a lamp at the
      // road side on most road tiles next to a house tile, now and then elsewhere in house biomes; the side alternates
      // only on road tiles in a village (a house tile within two tiles), farmland, snow and desert (lanterns on posts); on
      // the verge just outside the road band (half-width ~0.19 of the tile + a margin), following the bending road
      { let village = false; for (let dz = -2; dz <= 2 && !village; dz++) for (let dx = -2; dx <= 2; dx++) if (wfc.tileAt(wx + dx, wz + dz).id === 'house') { village = true; break; }
        const VERGE = 0.25, wobAt = (lz) => ROAD_WOB * Math.sin(2 * Math.PI * lz) * Math.sin(Math.PI * lz);
        if (village && tb !== 1 && tb !== 4 && id !== 'road_end' && r8() < 0.9 && keepsLamp(wx, wz)) {
          const sd = (wx + wz) & 1 ? 1 : -1, lz = 0.5 + (r8() - 0.5) * 0.16;
          const spot = id === 'road' ? [0.5 - wobAt(lz) + sd * VERGE, lz]                                   // either verge, alternating per tile
            : id === 'road_bend' ? [0.448, 0.552]                                                           // outside of the bend at its middle
            : id === 'road_t' || id === 'road_lane' ? [0.5 - wobAt(0.3) - VERGE, 0.3]                     // the verge opposite the side branch
            : [0.5 - VERGE, 0.5 - VERGE];                                                                   // crossroads: a corner verge
          put('lamp', spot[0], spot[1], 0, 1); P.at(-1).street = true; } } if (rnd() < 0.25 && tb !== 3) pushHens(); if (rnd() < 0.08) spawns.push('scrap'); edges(4); cluster(0.12, 0.15, pickAt('anchors', 0.12, 0.15), 4, 0.08); cluster(0.88, 0.85, pickAt('anchors', 0.88, 0.85), 4, 0.08); }
    // keep road centres, bridges and ponds clear of scattered pieces (a tile's own pieces are never filtered: wfc.md §5)
    const pieces = P.filter((p) => !p.scat || !onPath(p.x, p.z));
    for (const p of pieces) { const hh = hash2(Math.round(p.x * 97), Math.round(p.z * 89), 13) / 4294967296; p.hh = hh; p.mirror = !p.flat && !p.kind.startsWith('house') && p.kind !== 'sign' && p.kind !== 'lamp' && p.kind !== 'mill' && p.kind !== 'mailbox' && hh > 0.5;
      if (p.kind === 'washline' || p.kind === 'bunting') p.anim = 'sway'; if (p.kind === 'mill') p.anim = 'spin';
      if (p.box) p.smoke = p.kind === 'house_snow' ? (hh < 0.65 ? 1 : 0) : hh < 0.25 ? 1 : hh < 0.5 ? 2 : 0; }   // 1 always, 2 only after dusk
    return { id, rot, pieces, spawns, biome: tb, glade, pond: id === 'pond' ? { x: (wx + 0.5) * T, z: (wz + 0.5) * T, r: POND_R * T, kind: tb === 2 ? 'ice' : tb === 3 ? 'oasis' : 'pond' } : null };
  }

  // ---------------------------------------------------------------- cards never cut through each other
  // Every upright card stands on the page from y = 0, so two cards intersect exactly when their top-view segments
  // cross. Resolution is deterministic and local: (1) inside a tile, in priority order, a piece that would cut an
  // accepted one tries a parallel yaw, another yaw, a small nudge away and a smaller scale, else it is dropped;
  // (2) across tiles, a piece is dropped when it cuts a higher-priority piece of a neighbour tile (both sides decide
  // from the same tile-resolved data, so no pair can survive). Priority: houses > fences, rails, hedges > trees, lamps,
  // signs > low pieces, ties by a position hash.
  const TALL = new Set(['tree4', 'tree5', 'pine4', 'tree', 'tree2', 'tree3', 'pine', 'pine2', 'lamp', 'sign']), STRUCT = new Set(['fence', 'rail', 'hedge']);
  ['pine3', 'birch', 'snowpine', 'snowpine2', 'cactus', 'palm', 'snowman', 'mesa', 'mill', 'well', 'haystack', 'washline', 'bunting',
    'jgiant', 'jtree', 'jtree2', 'treefern', 'banana', 'papaya', 'cherry', 'cherryw', 'peach', 'magnolia', 'sprtree'].forEach((k) => TALL.add(k));
  const GIANT = new Set(['jgiant']);   // round 9: the rainforest giants win over every other tree when cards would cut
  const prio = (p) => (p.box ? 3 : p.street ? 2.5 : STRUCT.has(p.kind) ? 2 : GIANT.has(p.kind) ? 1.5 : TALL.has(p.kind) ? 1 : 0) + p.hh * 0.999;   // round 8: street lamps win the verge
  function segsOf(p) {
    if (p.flat) return [];
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    if (p.box) {         // the house footprint with its roof overhang: four walls
      const hw = 0.64, hd = 0.43, pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => [p.x + lx * c + lz * s, p.z - lx * s + lz * c]);
      return pts.map((a, i) => [...a, ...pts[(i + 1) % 4]]);
    }
    const k = CARD[p.kind], hw = k.hw * p.s + 0.004, m = p.mirror ? -1 : 1, out = [];
    for (const [lx, lz] of k.cross ? [[1, 0], [Math.cos(1.2), Math.sin(1.2)]] : [[1, 0]]) {
      const dx = m * lx * c + lz * s, dz = -m * lx * s + lz * c;
      out.push([p.x - dx * hw, p.z - dz * hw, p.x + dx * hw, p.z + dz * hw]);
    }
    return out;
  }
  const orient = (ax, az, bx, bz, cx, cz) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const segX = (a, b) => orient(a[0], a[1], a[2], a[3], b[0], b[1]) * orient(a[0], a[1], a[2], a[3], b[2], b[3]) < 0 && orient(b[0], b[1], b[2], b[3], a[0], a[1]) * orient(b[0], b[1], b[2], b[3], a[2], a[3]) < 0;
  const reach = (p) => (p.box ? 0.76 : p.flat ? 0 : CARD[p.kind].hw * p.s + 0.01);
  function cuts(p, q) {
    if (p.flat || q.flat || Math.hypot(p.x - q.x, p.z - q.z) > reach(p) + reach(q)) return false;
    const A = segsOf(p), B = segsOf(q);
    for (const a of A) for (const b of B) if (segX(a, b)) return true;
    const inside = (h, o) => { if (!h.box) return false; const c = Math.cos(-h.yaw), s = Math.sin(-h.yaw), lx = (o.x - h.x) * c - (o.z - h.z) * s, lz = (o.x - h.x) * s + (o.z - h.z) * c; return Math.abs(lx) < 0.64 && Math.abs(lz) < 0.43; };
    return inside(p, q) || inside(q, p);
  }
  const cacheL = new Map(), cacheF = new Map();
  function localContents(wx, wz) {
    const k = key(wx, wz); let c = cacheL.get(k); if (c) return c;
    const raw = rawContents(wx, wz), order = [...raw.pieces].sort((a, b) => prio(b) - prio(a)), kept = [];
    const inTile = (p) => p.x > wx * T + 0.03 && p.x < (wx + 1) * T - 0.03 && p.z > wz * T + 0.03 && p.z < (wz + 1) * T - 0.03;
    for (const p of order) {
      const hit = kept.find((q) => cuts(p, q));
      if (!hit) { kept.push(p); continue; }
      if (p.box || p.flat) { kept.push(p); continue; }
      const tries = [], dx = p.x - hit.x, dz = p.z - hit.z, dl = Math.hypot(dx, dz) || 1;
      // every alternative yaw stays camera-facing (within ±0.6 rad), or the fix itself shows a card edge-on
      const face = faceCam;
      const par = face(hit.yaw);
      tries.push({ yaw: par }, { yaw: face(p.yaw + 0.5) }, { yaw: face(p.yaw - 0.5) });
      for (const d of [0.08, 0.16, 0.24]) tries.push({ x: p.x + (dx / dl) * d, z: p.z + (dz / dl) * d }, { x: p.x + (dx / dl) * d, z: p.z + (dz / dl) * d, yaw: par });
      tries.push({ s: p.s * 0.8 }, { s: p.s * 0.8, yaw: par });
      let ok = null;
      for (const t of tries) { const c2 = { ...p, ...t }; if (inTile(c2) && !kept.some((q) => cuts(c2, q))) { ok = c2; break; } }
      if (ok) { if (ok.block) ok.block = p.block * (ok.s / p.s); kept.push(ok); }
    }
    c = { ...raw, pieces: kept, dropped: raw.pieces.length - kept.length };
    if (cacheL.size > 3000) cacheL.clear(); cacheL.set(k, c); return c;
  }
  // round 8b (user: "street lamps too dense, keep about 30 %; I want a sense of mystery when night falls"): a road tile in
  // a village is a lamp CANDIDATE; it keeps its lamp only if its hash is the lowest among the candidates within two
  // tiles along the axes (a blue-noise-like pick: lamps end up >= 3 tiles apart along a road; ~30 % of round 8's). Junctions and the village edge get a head start.
  function nearHouse(wx, wz) { for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (wfc.tileAt(wx + dx, wz + dz).id === 'house') return true; return false; }
  function lampScore(wx, wz) {
    const id = wfc.tileAt(wx, wz).id;
    if (!ROADS.has(id) || biomes.at(wx + 0.5, wz + 0.5) === 1 || biomes.at(wx + 0.5, wz + 0.5) === 4 || !nearHouse(wx, wz)) return Infinity;   // round 9: no lamps in the rainforest
    let edge = false; for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (!nearHouse(wx + dx, wz + dz)) edge = true;
    return hash2(wx, wz, seed + 881) / 4294967296 - (id === 'road_t' || id === 'road_x' || id === 'road_lane' ? 0.35 : 0) - (edge ? 0.2 : 0);
  }
  function keepsLamp(wx, wz) {   // compared with the candidates 1 tile away along the axes, and 2 away when the road runs through
    if (globalThis.__allLamps) return true;   // review aid: count round 8's lamps (before the 30 % pick)
    const k = wx + ',' + wz; if (lampCache.has(k)) return lampCache.get(k);
    const mine = lampScore(wx, wz); let win = mine < Infinity;
    for (let dz = -2; dz <= 2 && win; dz++) for (let dx = -2; dx <= 2; dx++) { if ((!dx && !dz) || (dx && dz) || (Math.abs(dx) === 2 && !(lampScore(wx + Math.sign(dx), wz) < Infinity)) || (Math.abs(dz) === 2 && !(lampScore(wx, wz + Math.sign(dz)) < Infinity))) continue; const o = lampScore(wx + dx, wz + dz); if (o < mine || (o === mine && (dx < 0 || (dx === 0 && dz < 0)))) { win = false; break; } }
    if (lampCache.size > 4096) lampCache.clear(); lampCache.set(k, win); return win;
  }
  function contents(wx, wz) {
    const k = key(wx, wz); let c = cacheF.get(k); if (c) return c;
    const own = localContents(wx, wz), nb = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dz) nb.push(...localContents(wx + dx, wz + dz).pieces);
    const pieces = own.pieces.filter((p) => !nb.some((q) => prio(q) > prio(p) && cuts(p, q)));
    const blockers = [];
    for (const p of pieces) { if (p.box) blockers.push({ x: p.x, z: p.z, r: 0.55 * HOUSE_KW, h: 1.1 * HOUSE_K, box: p.box }); else if (p.block) blockers.push({ x: p.x, z: p.z, r: p.block, h: 0.6 }); }
    // sight occluders (round 4b): every piece taller than ~1.3 hero heights, with its canopy radius and height, so the
    // camera's sight assist sees the big crowns that the bigger size table puts between the camera and the hero
    const occ = blockers.filter((b) => b.box).map((b) => ({ ...b }));
    for (const p of pieces) { const S = sets[p.kind]; if (!p.box && S && S.sy && S.sy * p.s > 1.3 * HERO_H) occ.push({ x: p.x, z: p.z, r: Math.max(0.12, (CARD[p.kind]?.hw ?? 0.2) * p.s * 0.85), h: S.sy * p.s }); }
    c = { ...own, pieces, blockers, occ, droppedSeam: own.pieces.length - pieces.length };
    if (cacheF.size > 3000) cacheF.clear(); cacheF.set(k, c); return c;
  }
  /** Count intersecting upright card pairs over an area of tiles (automated check: must read 0). */
  function cardCheck(x0, z0, n) {
    const all = [], grid = new Map(); let raw = 0, droppedTile = 0, droppedSeam = 0, adjusted = 0;
    for (let wz = z0; wz < z0 + n; wz++) for (let wx = x0; wx < x0 + n; wx++) { const c = contents(wx, wz), r = rawContents(wx, wz); raw += r.pieces.length; droppedTile += c.dropped; droppedSeam += c.droppedSeam; adjusted += c.pieces.filter((p) => !r.pieces.some((q) => q.x === p.x && q.z === p.z && q.yaw === p.yaw && q.s === p.s)).length; }
    for (let wz = z0; wz < z0 + n; wz++) for (let wx = x0; wx < x0 + n; wx++) for (const p of contents(wx, wz).pieces) { all.push(p); const g = key(Math.floor(p.x / T), Math.floor(p.z / T)); (grid.get(g) || grid.set(g, []).get(g)).push(p); }
    let pairs = 0, tall = 0, pieces = 0; const examples = [];
    for (const p of all) {
      if (p.flat) continue; pieces++;
      const gx = Math.floor(p.x / T), gz = Math.floor(p.z / T);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const q of grid.get(key(gx + dx, gz + dz)) || []) {
        if (q === p || (q.x < p.x || (q.x === p.x && q.z <= p.z))) continue;
        if (cuts(p, q)) { pairs++; if (TALL.has(p.kind) && TALL.has(q.kind)) tall++; if (examples.length < 5) examples.push(`${p.kind}@${p.x.toFixed(2)},${p.z.toFixed(2)} x ${q.kind}`); }
      }
    }
    return { tiles: n * n, raw, pieces, adjusted, droppedTile, droppedSeam, pairs, treePairs: tall, examples };
  }
  function onPath(x, z) {   // within a road / lane / water band (art coordinates of the tile under the point)
    const wx = Math.floor(x / T), wz = Math.floor(z / T), { id, rot } = wfc.tileAt(wx, wz);
    if (id === 'meadow' || id === 'forest') return false;
    const [lx, lz] = toLocal(x, z, wx, wz, rot);
    if (id === 'pond') return Math.hypot(lx - 0.5, lz - 0.5) < POND_R + 0.05;
    const jg = biomes.at(wx + 0.5, wz + 0.5) === 4;   // round 9: rainforest trails and streams are narrow
    const wobX = (id === 'road' || id === 'lane') ? ROAD_WOB * Math.sin(2 * Math.PI * lz) * Math.sin(Math.PI * lz) : 0, tol = jg ? 0.13 : id === 'road' || id === 'lane' ? 0.2 : 0.23;   // round 6: wobbling roads (prints.js samplePath)
    return Math.abs(lx - 0.5 + wobX) < tol || (id.includes('bend') || id.includes('_t') || id.includes('cross') || id === 'house' || id === 'road_lane') && (Math.abs(lz - 0.5) < (jg ? 0.13 : 0.23));
  }
  /** Inside a pond (wadeable since round 4b; a frozen pond is walked on as ice). */
  function pondAt(x, z, pad = 0) { const wx = Math.floor(x / T), wz = Math.floor(z / T); if (wfc.tileAt(wx, wz).id !== 'pond' || !contents(wx, wz).pond) return false; /* round 9: rainforest ponds are grown over */ return Math.hypot(x - (wx + 0.5) * T, z - (wz + 0.5) * T) < POND_R * T + pad; }
  /** 'pond' | 'river' | 'bridge' | 'ground' under a point (gameplay movement-collision.md: a surface with its own speed). */
  function pondKind(x, z) { return contents(Math.floor(x / T), Math.floor(z / T)).pond?.kind; }
  function surfaceAt(x, z) { if (pondAt(x, z)) return pondKind(x, z) === 'ice' ? 'ice' : 'pond'; if (onBridge(x, z)) return 'bridge'; if (waterAt(x, z)) return 'river'; return 'ground'; }
  /** Wadeable water under a point (river or open pond, not a bridge deck, not ice): slower, ripples, routed at a cost. */
  function wetAt(x, z) { const s = surfaceAt(x, z); return s === 'river' || s === 'pond'; }
  function waterAt(x, z) {   // river water (wadeable since round 4)
    const wx = Math.floor(x / T), wz = Math.floor(z / T), { id, rot } = wfc.tileAt(wx, wz);
    const lines = WATER[id]; if (!lines) return false;
    const [lx, lz] = toLocal(x, z, wx, wz, rot), half = biomes.at(wx + 0.5, wz + 0.5) === 4 ? 0.12 : 0.19;   // round 9: rainforest streams are narrow
    if (id === 'bridge' && Math.abs(lz - 0.5) < 0.16) return false;      // the deck crosses east-west in art space
    for (const l of lines) {
      if (l.length === 2) { if (Math.abs(lx - 0.5) < half) return true; }
      else { // quadratic bend from N through the centre to E: sample
        for (let i = 0; i <= 12; i++) { const t = i / 12, px = (1 - t) * (1 - t) * 0.5 + 2 * (1 - t) * t * 0.5 + t * t * 1, pz = (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * 0.5 + t * t * 0.5; if (Math.hypot(lx - px, lz - pz) < half) return true; }
      }
    }
    return false;
  }
  function onBridge(x, z) { const wx = Math.floor(x / T), wz = Math.floor(z / T), { id, rot } = wfc.tileAt(wx, wz); if (id !== 'bridge') return false; const [lx, lz] = toLocal(x, z, wx, wz, rot); return Math.abs(lz - 0.5) < 0.16 && Math.abs(lx - 0.5) < 0.3; }

  function spawnTile(wx, wz, now) {
    const c = contents(wx, wz), st = { wx, wz, ...c, items: [], decal: null, state: 'flat', riseAt: Infinity, foldAt: Infinity, ink: 0, born: now };
    const gname = c.id === 'pond' ? { pond: 'g_pond', ice: 'g_pond_ice', oasis: 'g_oasis' }[c.pond.kind] : c.biome === 4 && JGROUND[c.id] ? JGROUND[c.id] : GROUND[c.id];
    if (gname) { const set = decals[gname], i = set.alloc(waterCode(wx, wz, c)); if (i >= 0) { st.decal = { set, i }; const tn = c.id.startsWith('road') || c.id.startsWith('lane') || c.id === 'house' || c.id === 'bridge' ? ROAD_TINT[c.biome] : [1, 1, 1]; set.tint(i, ...tn); } }
    c.pieces.forEach((p, k) => {
      const set = sets[p.kind], i = set.alloc(p.mirror); if (i < 0) return;
      const hh = hash2(Math.round(p.x * 97), Math.round(p.z * 89), 13) / 4294967296, v = 0.9 + 0.16 * hh;   // per-piece tone (families-paper.md §4)
      set.tint(i, v, 0.92 + 0.12 * ((hh * 7.3) % 1), 0.9 + 0.12 * ((hh * 3.7) % 1));
      // layer: lying pieces stack a fraction of a millimetre apart so overlapping prints on the page never share a depth
      // (round 7: coplanar folded cards z-fought in the flat far third and flickered as the camera moved)
      const extra = p.kind === 'mill' ? sets.sails.alloc() : -1;
      st.items.push({ p, set, i, extra, h: makeHinge(p.flat ? Math.PI / 2 : 0), delay: k * 0.34 / Math.max(1, c.pieces.length), dirty: true, layer: (k * 7 + (wx & 1) * 3 + (wz & 1) * 5) % 13 });
    });
    tiles.set(key(wx, wz), st); stats.spawned++;
    return st;
  }
  function despawn(st) { for (const it of st.items) { it.set.release(it.i); if (it.extra >= 0) sets.sails.release(it.extra); } if (st.decal) st.decal.set.release(st.decal.i); tiles.delete(key(st.wx, st.wz)); }

  const _sh = new THREE.Matrix4(), _r = new THREE.Matrix4(), _sc = new THREE.Matrix4(), _s3 = new THREE.Matrix4(); let curT = 0;
  function writeItem(it) {
    const { p } = it, a = it.h.a, tilt = a - Math.PI / 2;                  // 0 flat (lying back), π/2 upright
    // round 5 variety (critics r4: clones): a slight lean of 0.5-2 deg on standing cards, and cottages that differ in width,
    // height and chimney side (mirrored), all from a hash of the position so a tile rebuilds identically
    const hv = hash2(Math.round(p.x * 61), Math.round(p.z * 67), 29) / 4294967296, hw2 = (hv * 13.7) % 1;
    const lean = p.flat || p.box ? 0 : (hv < 0.5 ? -1 : 1) * (0.009 + 0.026 * hw2);
    const lying = p.flat ? 0 : 1 - Math.min(1, Math.max(0, a) / (Math.PI / 2));   // 1 folded flat .. 0 upright
    const yLift = 0.004 + lying * (0.0015 + 0.0007 * it.layer);
    const S = it.set, bw = p.box ? 0.9 + 0.25 * hv : 1, bh = p.box ? 0.92 + 0.16 * hw2 : 1, mir = p.box ? (p.mirror || hw2 > 0.5) : (S.mesh ? p.mirror : false);   // batched cards mirror by UV (round 7)
    if (p.box) {
      // round 7 (user: "folded it must be a plane, now the house just lies down"): a parallel-fold pop-up box. Front and
      // back walls hinge on their bottom edges and stay parallel; the side walls and gables shear with them; the roof
      // rides on top. That whole mechanism is one affine map of the upright house: y' = y·cos φ, z' = z − y·sin φ (φ = 0
      // upright, π/2 folded), so at φ = π/2 every face lies in the page plane, printed side up (front wall, then the
      // roof slopes behind it), and rises by unfolding (papercraft mechanisms.md: box / parallel folds; papertrails
      // fold.js: every piece folds flat on the page). Faces stack by their upright height (ε·y) so the flat print never
      // z-fights: the roof lies over the wall tops it overhangs.
      const phi = Math.PI / 2 - a, c = Math.cos(phi), sn = Math.sin(phi), eps = 0.0055, cy = c + eps * (1 - Math.min(1, Math.max(0, c)));
      _sh.set(1, 0, 0, 0, 0, cy, 0, 0, 0, -sn, 1, 0, 0, 0, 0, 1);
      _sc.makeScale((mir ? -1 : 1) * p.s * S.sx * bw, p.s * S.sy * bh, p.s * S.sz);
      _r.makeRotationY(p.yaw); _m.copy(_r).multiply(_sh).multiply(_sc); _m.setPosition(p.x, 0.004 + lying * 0.0012, p.z); S.set(it.i, _m);
      return;
    }
    const up = 1 - lying, sway = p.anim === 'sway' ? up * (0.05 * Math.sin(curT * 1.9 + hv * 9) + 0.025 * Math.sin(curT * 3.7 + hv * 3)) : 0;   // round 7: cloth and flags flutter
    // round 8b (user: "a folded tree must be a flat plane like the house; only popping up makes it 4-sided"): every upright
    // card folds by the same parallel fold as the cottages, y' = y·cos φ, z' = z − y·sin φ. For the front card (z = 0)
    // that is exactly the old hinge rotation; for the slotted cross card (a plane through the vertical slot line) it
    // lays the cross flat too, the two cards still meeting only along the slot line, as a real slotted pop-up does
    // (papercraft mechanisms.md: slotted crosses fold flat with the page). A rotation would have left the cross card
    // standing up as a fin. Folded, the cross card's halves sit a hair above / below the front card (y += kz·z), so the
    // flat print never z-fights.
    const phi = Math.PI / 2 - Math.max(0, Math.min(Math.PI / 2, a)), c = Math.cos(phi), sn = Math.sin(phi), kz = 0.012 * lying;
    _sh.set(1, 0, 0, 0, 0, c, kz, 0, 0, -sn, 1, 0, 0, 0, 0, 1);
    _r.makeRotationY(p.yaw); _e.set(sway, 0, lean + sway * 0.4, 'XYZ'); _s3.makeRotationFromEuler(_e);
    _sc.makeScale((mir ? -p.s : p.s) * S.sx * bw, p.s * S.sy * bh, p.s * S.sz);
    _m.copy(_r).multiply(_sh).multiply(_s3).multiply(_sc); _m.setPosition(p.x, yLift, p.z); S.set(it.i, _m);
    _e.set(tilt + sway, p.yaw, lean + sway * 0.4, 'YXZ'); _q.setFromEuler(_e);
    if (it.extra >= 0) {   // windmill sails: their own card in front of the tower top, spinning about its centre (they fold with the tower)
      const SS = sets.sails, hs = SS.sy * p.s, ht = S.sy * p.s * 0.8, spin = up * curT * 0.9 + hv * 6;
      _r.makeRotationFromQuaternion(_q); _sc.makeRotationZ(spin);
      const off = _p.set(0, ht, 0.06 * p.s).applyQuaternion(_q);
      _m.copy(_r).multiply(_sc).multiply(_sh.makeTranslation(0, -hs / 2, 0)).multiply(_s3.makeScale(SS.sx * p.s, hs, SS.sz * p.s));
      _m.setPosition(_m.elements[12] + p.x + off.x, _m.elements[13] + yLift + off.y + 0.002, _m.elements[14] + p.z + off.z); SS.set(it.extra, _m);
    }
  }
  function writeDecal(st) {
    if (!st.decal) return; const s = Math.min(1, st.ink);
    _e.set(0, -st.rot * Math.PI / 2, 0); _q.setFromEuler(_e);
    _m.compose(_p.set((st.wx + 0.5) * T, 0.003, (st.wz + 0.5) * T), _q, _s.set(s > 0.01 ? T : 0, 1, s > 0.01 ? T : 0)); st.decal.set.set(st.decal.i, _m);
  }

  // In tiles. The rising ring must sit INSIDE the frame so the fold-up is seen (round 2 used rise 4.4: everything in frame
// was already up). Default camera (dist 10, pitch 32°, fov 28°) sees ~4.9 tiles ahead, ~2.1 behind and ~±2.8 to the
// sides at the traveller: rise 2.3 around a centre 1.0 tile ahead leaves the far third and the side margins flat
// (printed, lying on the page) and rising as you walk. Fold back only beyond 3.6 tiles from the traveller (hysteresis).
const R = { spawn: 6.2, rise: 2.3, near: 1.07, bias: 1.0, fold: 3.6, despawn: 7.2 };
  let risesThisFrame = 0;
  /** Reveal around (px, pz) with a centre pushed ahead of the walker; t = sim time. */
  function update(dt, t, px, pz, vx, vz, onFlap) {
    risesThisFrame = 0; curT = t;
    const sp = Math.hypot(vx, vz), ax = sp > 0.05 ? (vx / sp) * R.bias * T : 0, az = sp > 0.05 ? (vz / sp) * R.bias * T : 0;
    const cx = (px + ax) / T, cz = (pz + az) / T, tx = Math.floor(px / T), tz = Math.floor(pz / T), Rs = Math.ceil(R.spawn);
    let spawnedNow = 0;
    for (let dz = -Rs; dz <= Rs; dz++) for (let dx = -Rs; dx <= Rs; dx++) {
      const wx = tx + dx, wz = tz + dz, d = Math.hypot(wx + 0.5 - px / T, wz + 0.5 - pz / T);
      if (d <= R.spawn && !tiles.has(key(wx, wz)) && spawnedNow < 4) { spawnTile(wx, wz, t); spawnedNow++; }
    }
    for (const st of tiles.values()) {
      const d = Math.hypot(st.wx + 0.5 - px / T, st.wz + 0.5 - pz / T), dr = Math.hypot(st.wx + 0.5 - cx, st.wz + 0.5 - cz);
      if (d > R.despawn && st.state !== 'rising' && st.items.every((it) => it.h.mode === 'rest' || it.p.flat)) { despawn(st); continue; }
      st.ink = Math.min(1, st.ink + dt / 0.45); writeDecal(st);
      if (st.state === 'flat' && (dr < R.rise || d < R.rise * R.near) && st.riseAt === Infinity) {
        const j = (hash2(st.wx, st.wz, seed + 5) / 4294967296 - 0.5) * 0.07; st.riseAt = t + Math.max(0, dr * 0.055 + j);
      }
      if (st.state === 'flat' && t >= st.riseAt && risesThisFrame < 6) { st.state = 'up'; risesThisFrame++; stats.rises++; st.items.forEach((it) => { it.riseT = t + it.delay; }); if (onFlap && st.items.length) onFlap(st, Math.max(0.15, 1 - d / R.rise)); }
      if (st.state === 'up' && d > R.fold) { if (st.foldAt === Infinity) st.foldAt = t + 2; else if (t >= st.foldAt) { st.state = 'flat'; st.riseAt = Infinity; st.foldAt = Infinity; stats.folds++; st.items.forEach((it) => { if (!it.p.flat) hingeFold(it.h); }); } }
      else if (st.state === 'up') st.foldAt = Infinity;
      for (const it of st.items) {
        if (st.state === 'up' && !st.hold && it.h.mode !== 'latched' && it.h.mode !== 'rise' && !it.p.flat && t >= it.riseT) hingeRaise(it.h);
        const moving = it.h.mode === 'rise' || it.h.mode === 'latched' && Math.abs(it.h.v) > 1e-3 || it.h.mode === 'fall';
        if (moving || it.dirty) { hingeStep(it.h, dt); writeItem(it); it.dirty = false; }
        else if (it.p.anim && st.state === 'up' && d < R.fold) writeItem(it);   // round 7: animated details (flutter, sails)
      }
    }
    stats.maxActive = Math.max(stats.maxActive, tiles.size);
    for (const b of batches) b.flush();
  }

  /** Walk field: is the point free for a walker of radius r? Rivers and ponds are wadeable (surfaceAt, round 4b). */
  function blocked(x, z, r = 0.1) {
    const wx = Math.floor(x / T), wz = Math.floor(z / T);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const st = tiles.get(key(wx + dx, wz + dz)); const bl = st ? st.blockers : contents(wx + dx, wz + dz).blockers;
      for (const b of bl) {
        if (b.box) { const c = Math.cos(-b.box.yaw), s = Math.sin(-b.box.yaw), lx = (x - b.x) * c - (z - b.z) * s, lz = (x - b.x) * s + (z - b.z) * c; if (Math.abs(lx) < b.box.hw + r && Math.abs(lz) < b.box.hd + r) return 'house'; }
        else if (Math.hypot(x - b.x, z - b.z) < b.r + r) return 'tree';
      }
    }
    return null;
  }
  /** Creatures on land keep out of rivers too. */
  function blockedDry(x, z, r = 0.1) { return blocked(x, z, r) || (waterAt(x, z) ? 'river' : pondAt(x, z, r) ? 'pond' : null); }
  /** Occluders for the sight test: circles/boxes with height near a point. */
  function occluders(x, z) { const out = [], wx = Math.floor(x / T), wz = Math.floor(z / T); for (let dz = -2; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const st = tiles.get(key(wx + dx, wz + dz)); if (st && st.state === 'up') out.push(...(st.occ || st.blockers)); } return out; }

  /** Review aid (?foldtest=1, round 7): fold the nearest cottage tile flat and raise it again on demand. */
  function foldTest(x, z, fold) {
    let best = null, bd = 9; for (const st of tiles.values()) { if (!st.pieces.some((p) => p.box)) continue; const d = Math.hypot((st.wx + 0.5) * T - x, (st.wz + 0.5) * T - z); if (d < bd) { bd = d; best = st; } }
    // round 9: no cottage nearby (the rainforest has none): fold the nearest tile with a giant or slotted tree instead
    if (!best) for (const st of tiles.values()) { if (!st.pieces.some((p) => p.kind === 'jgiant' || CARD[p.kind]?.cross)) continue; const d = Math.hypot((st.wx + 0.5) * T - x, (st.wz + 0.5) * T - z); if (d < bd) { bd = d; best = st; } }
    if (!best) return;
    // round 8b: also the nearest tile with a slotted-cross tree, so a tree and a house fold flat side by side
    let tree = null, td = 9; if (!best.pieces.some((p) => CARD[p.kind]?.cross)) for (const st of tiles.values()) { if (st === best || !st.pieces.some((p) => CARD[p.kind]?.cross)) continue; const d = Math.hypot(st.wx - best.wx, st.wz - best.wz); if (d < td) { td = d; tree = st; } }
    for (const t of tree ? [best, tree] : [best]) { if (fold && !t.hold) { t.hold = true; t.items.forEach((it) => { if (!it.p.flat) hingeFold(it.h); }); } else if (!fold && t.hold) t.hold = false; }
  }
  /** Chimney tops of upright cottages that smoke (round 7): snowy houses about half, others a few, more after dusk. */
  const _ct = new THREE.Vector3(), _cq = new THREE.Quaternion(), _cy = new THREE.Vector3(0, 1, 0);
  function chimneys(x, z, night, max = 10) {
    const out = [], wx = Math.floor(x / T), wz = Math.floor(z / T);
    for (let dz = -3; dz <= 2; dz++) for (let dx = -3; dx <= 3; dx++) {
      const st = tiles.get(key(wx + dx, wz + dz)); if (!st || st.state !== 'up') continue;
      for (const it of st.items) { const p = it.p; if (!p.box || !(p.smoke === 1 || (p.smoke === 2 && night > 0.4))) continue;
        const up = Math.max(0, Math.min(1, (it.h.a - 1.2) / 0.37)); if (up <= 0) continue;
        const hv = hash2(Math.round(p.x * 61), Math.round(p.z * 67), 29) / 4294967296, hw2 = (hv * 13.7) % 1, bw = 0.9 + 0.25 * hv, bh = 0.92 + 0.16 * hw2, mir = p.mirror || hw2 > 0.5;
        const k = HOUSE_K, Hh = 0.62 * k, R = 0.42 * k;
        _ct.set((mir ? -1 : 1) * (1.15 * HOUSE_KW / 2 - 0.27 * HOUSE_KW) * bw * p.s, (Hh + R + 0.14 * k) * bh * p.s, 0.11 * HOUSE_KW * p.s).applyQuaternion(_cq.setFromAxisAngle(_cy, p.yaw));
        out.push({ x: p.x + _ct.x, y: _ct.y + 0.004, z: p.z + _ct.z, seed: hv, k: up, d: Math.hypot(p.x - x, p.z - z) }); }
    }
    out.sort((a, b) => a.d - b.d); return out.slice(0, max);
  }
  // ---------------------------------------------------------------- water flow (round 8)
  // The water shader draws ripple strokes in the tile's art frame; this picks the flow direction along that frame so
  // neighbouring tiles agree: along the river from the edge that faces away from FLOW_D to the one that faces it (the
  // projection is continuous along a river, papertrails water.js). Ponds circle; ice has no strokes.
  const FLOW_D = [0.83, 0.56];
  function waterCode(wx, wz, c) {
    if (c.id === 'pond') return c.pond.kind === 'ice' ? 0 : 3;
    if (!WATER[c.id]) return 0;
    const bend = c.id === 'river_bend', a = toWorld(0.5, 0, wx, wz, c.rot), b = bend ? toWorld(1, 0.5, wx, wz, c.rot) : toWorld(0.5, 1, wx, wz, c.rot);
    const sg = (b[0] - a[0]) * FLOW_D[0] + (b[1] - a[1]) * FLOW_D[1] >= 0 ? 1 : -1;
    return (bend ? 2 : 1) * sg;
  }
  /** World flow direction and speed (units/s) of open water at a point, matching the shader's strokes; null if dry. */
  function flowAt(x, z) {
    const wx = Math.floor(x / T), wz = Math.floor(z / T), c = contents(wx, wz), code = waterCode(wx, wz, c); if (!code) return null;
    if (c.id === 'pond') { if (Math.hypot(x - c.pond.x, z - c.pond.z) > c.pond.r * 0.92) return null; }
    else if (!waterAt(x, z)) return null;
    const [lx, lz] = toLocal(x, z, wx, wz, c.rot), k = Math.abs(code), sg = Math.sign(code);
    let tx, tz, sp;
    if (k === 1) { tx = 0; tz = sg; sp = 0.085; }
    else if (k === 2) { const th = Math.atan2(lz, lx - 1); tx = Math.sin(th) * sg; tz = -Math.cos(th) * sg; sp = 0.085; }
    else { const vx = lx - 0.5, vz = lz - 0.5, l = Math.hypot(vx, vz) || 1; tx = -vz / l; tz = vx / l; sp = 0.03 / 0.3 * Math.max(0.06, l); }   // ponds circle (the shader's angular speed)
    const p0 = toWorld(lx, lz, wx, wz, c.rot), p1 = toWorld(lx + tx * 0.01, lz + tz * 0.01, wx, wz, c.rot), dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1;
    return { dx: dx / l, dz: dz / l, speed: sp * T, biome: c.biome, pond: c.id === 'pond' };
  }
  /** Big flower clusters on risen tiles near a point (round 8b, user: "butterflies only now and then, and only at large
   *  clusters of flower bushes"): a flower piece with >= 5 flower pieces within 0.9 units seeds a cluster; clusters are
   *  kept greedily by size (no two within one tile) and only the biggest `max` qualify. */
  const FLOWER = new Set(['flowers', 'flowers2', 'tulips', 'daisies', 'spbush2', 'jflower', 'heliconia']);   // round 9: spring beds and tropical flowers count too
  function flowerClusters(x, z, max = 3) {
    const fl = [], wx = Math.floor(x / T), wz = Math.floor(z / T);
    for (let dz = -3; dz <= 2; dz++) for (let dx = -3; dx <= 3; dx++) {
      const st = tiles.get(key(wx + dx, wz + dz)); if (!st || st.state !== 'up' || st.biome === 2) continue;
      for (const p of st.pieces) if (FLOWER.has(p.kind)) fl.push({ x: p.x, z: p.z, b: st.biome });
    }
    const R = 0.9, cand = [];
    for (const p of fl) { let n = 0, sx = 0, sz = 0; for (const q of fl) if (Math.hypot(q.x - p.x, q.z - p.z) < R) { n++; sx += q.x; sz += q.z; } if (n >= 5) cand.push({ x: sx / n, z: sz / n, n, b: p.b, id: Math.round(p.x * 131 + p.z * 977) }); }
    cand.sort((a, b) => b.n - a.n || a.id - b.id);
    const out = []; for (const c of cand) { if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < T)) continue; out.push(c); if (out.length >= max) break; }
    return out;
  }

  /** Round 9: perch hosts on a risen tile (the tallest crowns): perched birds sit on them, and hide while the host folds. */
  function perches(st, kinds) { const out = []; for (const it of st.items) if (kinds.includes(it.p.kind)) out.push({ p: it.p, it, h: (sets[it.p.kind].sy || 1) * it.p.s }); return out; }
  /** Night light pools (round 5): lamp posts and cottages (lit windows) on risen tiles near a point, nearest first. */
  function lightSources(x, z, max = 8) {
    const out = [], wx = Math.floor(x / T), wz = Math.floor(z / T);
    for (let dz = -3; dz <= 2; dz++) for (let dx = -3; dx <= 3; dx++) {
      const st = tiles.get(key(wx + dx, wz + dz)); if (!st || st.state !== 'up') continue;
      for (const p of st.pieces) if (p.kind === 'lamp') out.push({ x: p.x, z: p.z, r: 0.85, k: 0.95 }); else if (p.box) out.push({ x: p.x, z: p.z, r: 1.0, k: 0.5 });   // round 6: wider warm pools (critics r5); round 8b: a little smaller and dimmer, darker gaps (user: mystery at night)
    }
    out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return out.slice(0, max);
  }

  return { wfc, tiles, update, blocked, blockedDry, waterAt, wetAt, pondAt, surfaceAt, onBridge, occluders, lightSources, chimneys, foldTest, flowAt, flowerClusters, perches, stats, sets, decals, batches, R, contents, cardCheck, spawnTile, despawn, T, biomes,
    reset() { for (const st of [...tiles.values()]) despawn(st); },
    tileAt: (x, z) => wfc.tileAt(Math.floor(x / T), Math.floor(z / T)) };
}
