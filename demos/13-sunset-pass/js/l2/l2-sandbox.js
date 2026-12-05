// Level 2, step 1: the object sandbox (?map=sandbox2). A small flat test area where every object observed in the two
// references (SCENE-BRIEF L2.2) stands in labelled groups under the night preset: (1) meadow, (2) trees, (3) garden
// island with the cottage, (4) water edge with the moon. The hero walks it with the normal controls; no monsters, no
// traps, no encounters. Builds a world object with the same API level 1 exposes (world.js header), so game, camera,
// fx, audio and the check API run unchanged.
// Views: ?view=overview|meadow|trees|garden|water (+ close-up helpers cottage, plumes, spiral, moon); &czoom= overrides
// the zoom; ?labels=0 hides the ground labels.
import * as THREE from 'three';
import { G } from '../state.js';
import { Soup, L } from '../soup.js';
import { MAT } from '../look.js';
import { R, worldToScreen } from '../render.js';
import { attachObstacles } from '../world.js';
import * as PX from '../lib/pixel-font.js';
import { LAY, toW, toAB, rngOf } from './l2-common.js';
import { buildGround, populateMeadow, shoreA } from './l2-ground.js';
import { plant, buildPlants } from './l2-plants.js';
import { spiralBushes, spiralTree, conePine, bigTree } from './l2-trees.js';
import { buildGarden, chest } from './l2-garden.js';
import { buildWater } from './l2-water.js';

const SQ = Math.SQRT1_2, I = LAY.island, ST = LAY.stairs;
const rectSD = (a, b, a0, a1, b0, b1) => Math.max(a0 - a, a - a1, b0 - b, b - b1);

export function buildSandbox(scene) {
  const W = {
    props: [], obstacles: [], encounters: [], trapSlots: [], checkpoints: [], lights: [], landmarks: [], rng: rngOf(G.seed ^ 0x2b2),
    road: { length: 1, s0: 0, total: 1, N: 0, RA: [], RB: [], RH: [], RW: [], RS: [] }, sandbox: true,
    goal: { x: 1e4, z: 1e4, y: 0, s: 0, t: 1, halfWidth: 0, tx: 0, tz: 1 }, arena: { x: 1e4, y: 0, z: 1e4, r: 1 },
  };
  G.world = W;
  // ------------------------------------------------ walkable shape: land ∪ stairs ∪ island top (signed, < 0 inside)
  W.excessAB = (a, b) => Math.min(
    Math.max(LAY.land.a0 + 0.3 - a, a - (shoreA(b) - 0.35), Math.abs(b) - (LAY.land.b1 - 0.3)),
    rectSD(a, b, ST.a0 - 0.6, ST.a1 + 1.2, ST.b0 + 0.35, ST.b1 - 0.35),   // overlaps the island so the seam has no ridge
    rectSD(a, b, I.a0 - 0.05, I.a1 - 0.3, I.b0 + 0.3, I.b1 - 0.3));
  W.excess = (x, z) => { const [a, b] = toAB(x, z); return W.excessAB(a, b); };
  W.corridorContains = (x, z) => W.excess(x, z) <= 0.001;
  W.heightAt = (x, z) => {
    const [a, b] = toAB(x, z);
    if (a >= I.a0 - 0.02 && a <= I.a1 && b >= I.b0 && b <= I.b1) return I.top;
    if (b >= ST.b0 && b <= ST.b1 && a >= ST.a0 && a < I.a0) return I.top * Math.max(0, Math.min(1, (a - ST.a0) / (ST.a1 - ST.a0)));
    if (a <= shoreA(b) && a >= LAY.land.a0 && Math.abs(b) <= LAY.land.b1) return 0;
    return LAY.water;
  };
  W.terrainAB = (a, b) => { const [x, z] = toW(a, b); return W.heightAt(x, z); };
  // road stubs: no road here. roadAt returns a point one unit up the screen from the last queried position, so the
  // camera keeps a small look-ahead (game.js updateCamera) without drifting toward any fixed point.
  let lx = 0, lz = 0;
  W.roadT = (x, z) => { lx = x; lz = z; return 0; };
  W.roadAt = (s, out = {}) => { out.x = lx - SQ; out.z = lz - SQ; out.y = W.heightAt(out.x, out.z); out.a = 0; out.b = 0; out.hw = 4; out.s = 0; out.t = 0; out.tx = -SQ; out.tz = -SQ; return out; };
  W.roadAtT = (t, out) => W.roadAt(0, out);
  W.sAtA = () => 0;
  W.nearestAB = (a, b, out = {}) => { out.i = 0; out.d = 99; out.side = 1; out.h = 0; out.hw = 0; out.s = 0; return out; };
  attachObstacles(W);

  // ------------------------------------------------ build
  const S = new Soup(), group = new THREE.Group(); group.name = 'sandbox2';
  buildGround(S);
  W.lights.push(populateMeadow(S, W, plant, chest));
  // meadow front: a cluster of spiral bushes (as in the meadow reference's foreground)
  for (const o of spiralBushes(S, -15.6, -9.5, 9, 701, 2.6)) W.addObstacle({ type: 'circle', x: o.x, z: o.z, r: o.r, y0: -1, y1: 2, kind: 'bush' });
  // trees group
  for (const o of spiralBushes(S, -13.2, 9.5, 11, 703, 2.6)) W.addObstacle({ type: 'circle', x: o.x, z: o.z, r: o.r, y0: -1, y1: 2, kind: 'bush' });
  for (const t of [spiralTree(S, -6.8, 7.4, 711, 3.5), spiralTree(S, -2.4, 4.6, 713, 2.7), conePine(S, -4.2, 15.6, 721, 5.4), conePine(S, -1.2, 17.6, 723, 4.4), conePine(S, -7.6, 18.0, 725, 6.0), bigTree(S, -9.8, 13.6, 731, 1.0)])
    W.addObstacle({ type: 'circle', x: t.x, z: t.z, r: t.r, y0: -1, y1: 6, kind: 'tree' });
  buildGarden(S, W, W.lights);
  buildWater(group, S, W, plant);
  const mesh = new THREE.Mesh(S.build(), MAT.world); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'sandboxStatic'; group.add(mesh);
  W.plantCounts = buildPlants(group);
  scene.add(group); W.group = group;

  // ------------------------------------------------ spawn, views, labels, tilt-shift field
  const sp = toW(LAY.spawn.a, LAY.spawn.b);
  W.checkpoints.push({ i: 0, x: sp[0], z: sp[1], y: 0, spawnX: sp[0], spawnZ: sp[1], lit: true, prop: null, s: 0 });
  const V = (a, b, zoom) => { const [x, z] = toW(a, b); return { x, z, y: W.heightAt(x, z), tx: -SQ, tz: -SQ, zoom }; };
  W.views = {
    overview: V(1.2, 0, 0.6), meadow: V(-9.2, -10.6), trees: V(-9.6, 5.6), garden: V(11.6, -11), water: V(4.3, 10.6),
    cottage: V(13.6, -11), plumes: V(-8.2, -13.6), spiral: V(-9.2, 5.4), moon: V(4.6, 12.4),
  };
  W.labels = [
    { text: '1  MEADOW', a: -16.6, b: -11 }, { text: '2  TREES', a: -16.6, b: 10 }, { text: '3  GARDEN ISLAND', a: 4.2, b: -16.8 }, { text: '4  WATER EDGE', a: 3.6, b: 16.5 },
  ];
  W.corridorTex = makeVisualCorridor();
  return W;
}

// Distance outside the sandbox square (a −18..22, b −20..20) as the tilt-shift field (R = excess / 40), road space.
function makeVisualCorridor() {
  const N = 64, a0 = -40, b0 = -50, sa = 100, sb = 100, data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = a0 + (i + 0.5) / N * sa, b = b0 + (j + 0.5) / N * sb, ex = Math.max(0, rectSD(a, b, -18, 22, -20, 20));
    data[(j * N + i) * 4] = Math.min(255, ex / 40 * 255); data[(j * N + i) * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  return { tex, a0, b0, sa, sb };
}

// ------------------------------------------------ minimal HUD: one plate, ground labels anchored to the world
let ctx = null;
const _s = {};
export function drawL2Hud() {
  const cv = document.getElementById('hud'); if (!cv) return;
  if (!ctx) ctx = cv.getContext('2d');
  const Wd = cv.width, Hd = cv.height, dpr = R.dpr || 1, s = PX.hudScale({ cssW: Wd / dpr, cssH: Hd / dpr, dpr, needW: 210 });
  ctx.clearRect(0, 0, Wd, Hd); ctx.imageSmoothingEnabled = false;
  const W = G.world; if (!W) return;
  if (G.params.labels !== '0') for (const lb of W.labels) {
    const [x, z] = toW(lb.a, lb.b), p = worldToScreen(x, W.heightAt(x, z) + 0.05, z, _s);
    if (!p.inView) continue;
    PX.text(ctx, lb.text, p.x, p.y, s, '#d8e4f0', { align: 'c', shadow: '#05070c', alpha: 0.9 });
  }
  if (G.params.hud2 !== '0') {
    const t1 = 'LEVEL 2 SANDBOX - MOONLIT GARDEN', t2 = 'WASD move, Space roll, wheel zoom';
    const w = Math.max(PX.measure(t1), PX.measure(t2)) * s + 8 * s;
    PX.plate(ctx, 6 * s, 6 * s, w, 24 * s, s, { border: '#2c3a52', fill: 'rgba(6,9,16,0.82)', hi: '#4a6a9a' });
    PX.text(ctx, t1, 10 * s, 9 * s, s, '#e6eefa', { shadow: '#000' });
    PX.text(ctx, t2, 10 * s, 18 * s, s, '#93a6c0', { shadow: '#000' });
  }
}
void L;
