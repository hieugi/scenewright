// Round 8 (user notes): bits drifting on the water with the current (paper leaves in the autumn farmland and the pine
// wood, a few snowflakes in the snow), and paper butterflies fluttering over some flower beds by day
// (round 8b: only now and then, only at large flower clusters, in six tints and several sizes).
// Floaters follow world.flowAt (the same flow frame as the water shader's ripple strokes), so they travel with the
// strokes; butterflies are a pure function of time and their bed, like the other ambient life (life.js).
// Three draw calls at most: leaf floaters, snow floaters, butterflies (a mesh with nothing visible is skipped).
import * as THREE from 'three';
import { rectUV } from './prints.js';
import { GeoBuilder, HERO_H } from './world.js';
import { mulberry32 } from './lib/paper.js';

const TAU = Math.PI * 2, FORCE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('bfly');
function quadGeo(name) { const b = new GeoBuilder(), r = rectUV(name); b.quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0], [0, 0, 1], r); return b.build(); }
/** A creased card (body along local y, wing tips at z = b): scaling z by the beat folds the wings (papertrails creasedQuad). */
function creasedGeo(name) {
  const r = rectUV(name), b = 0.2, um = (r.u0 + r.u1) / 2, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, b, 0, -0.5, 0, 0, 0.5, 0, -0.5, 0.5, b, 0, -0.5, 0, 0.5, -0.5, b, 0.5, 0.5, b, 0, 0.5, 0], 3));
  const nx = 0.37, nz = 0.93;
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, -nx, 0, nz, -nx, 0, nz, -nx, 0, nz, -nx, 0, nz], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([r.u0, r.v0, um, r.v0, um, r.v1, r.u0, r.v1, um, r.v0, r.u1, r.v0, r.u1, r.v1, um, r.v1], 2));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(8), 1));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); geo.computeBoundingSphere(); return geo;
}

export const DRIFT = {
  floaters: { n: 18, target: 12, life: [9, 15], size: { leaf: [0.07, 0.1], flake: [0.035, 0.05], petal: [0.04, 0.06] }, box: 5.5 },
  // round 9 (user: "blossom petals falling onto the rivers and ponds" in the spring wood; bees near flowers): petals float
  // with the current; bees buzz over the flower clusters of the spring wood by day, not in the rain
  bees: { max: 8, per: [2, 4], loop: 0.18, height: [0.12, 0.34], size: 0.08 },
  // wingspan ~0.3 hero heights (as the ratio table's birds in flight), hovering clear of the flowers so it reads against them
  // round 8b (user: "too many; only now and then, only at large flower clusters; vary size and colour"): a cluster hosts
  // 1-3 butterflies during a seeded window of 20-40 s in a 60-100 s period; wingspan 0.18-0.38 H, six wing tints
  butterflies: { max: 9, span: [0.18 * HERO_H, 0.38 * HERO_H], height: [0.16, 0.5], loop: 0.24, flap: 13, rest: [1.2, 2.2], cycle: [5, 8],
    clusters: 3, period: [60, 100], window: [20, 40], ease: 1.6,
    tints: [[1, 1, 1], [1, 0.93, 0.45], [1, 0.58, 0.2], [0.55, 0.78, 1], [0.78, 0.62, 0.95], [0.95, 0.3, 0.3]] },
};

export function createDrift({ fxMat, scene, world, seed = 1 }) {
  const mk = (geo, n, shadow) => {
    const m = new THREE.InstancedMesh(geo, fxMat, n); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = false; m.count = n;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO); scene.add(m); return m;
  };
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  const F = DRIFT.floaters, leaves = mk(quadGeo('leafbit'), F.n, false), leaves2 = mk(quadGeo('leafbit2'), F.n, false), flakes = mk(quadGeo('snowbit'), F.n, false), petalsW = mk(quadGeo('petalbit'), F.n, false);
  for (let i = 0; i < F.n; i++) petalsW.instanceColor.setXYZ(i, ...[[1, 0.8, 0.87], [1, 0.97, 0.97], [0.98, 0.74, 0.83]][i % 3]);   /* round 9b: petals on the water tinted pink or white like the falling ones */
  const bees = mk(quadGeo('bee'), DRIFT.bees.max, false);
  const flies = mk(creasedGeo('bfly'), DRIFT.butterflies.max, true);
  const rnd = mulberry32(seed * 7 + 41), pool = Array.from({ length: F.n }, () => ({ live: false })), stats = { floaters: 0, butterflies: 0 };

  function spawn(px, pz) {
    const f = pool.find((q) => !q.live); if (!f) return;
    const a = rnd() * TAU, d = 0.8 + rnd() * F.box, x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d - 1.2, fl = world.flowAt(x, z);
    if (!fl || fl.biome === 3 || (fl.biome === 1 && rnd() < 0.5)) return;          // no leaves in the desert, fewer in the pine wood
    f.live = true; f.x = x; f.z = z; f.age = 0; f.life = F.life[0] + rnd() * (F.life[1] - F.life[0]); f.yaw = rnd() * TAU; f.spin = (rnd() - 0.5) * 0.6;
    f.kind = fl.biome === 2 ? 'flake' : fl.biome === 5 && rnd() < 0.85 ? 'petal' : rnd() < 0.5 ? 'leaf' : 'leaf2'; const sz = F.size[f.kind === 'flake' ? 'flake' : f.kind === 'petal' ? 'petal' : 'leaf']; f.s = sz[0] + rnd() * (sz[1] - sz[0]);
    f.bob = rnd() * TAU; f.dying = false;
  }
  function floaters(dt, time, px, pz) {
    let live = 0; for (const f of pool) if (f.live) live++;
    for (let k = 0; k < 2 && live < F.target; k++) { spawn(px, pz); live = pool.filter((q) => q.live).length; }
    const idx = { leaf: 0, leaf2: 0, flake: 0, petal: 0 }, mesh = { leaf: leaves, leaf2: leaves2, flake: flakes, petal: petalsW };
    for (const f of pool) {
      if (!f.live) continue;
      f.age += dt; const fl = world.flowAt(f.x, f.z);
      if (!fl || Math.hypot(f.x - px, f.z - pz) > F.box + 3) f.dying = true; else { f.x += fl.dx * fl.speed * dt; f.z += fl.dz * fl.speed * dt; }
      if (f.dying) f.age = Math.max(f.age, f.life - 0.6);
      if (f.age >= f.life) { f.live = false; continue; }
      const g = Math.min(1, f.age / 0.5) * Math.min(1, (f.life - f.age) / 0.6), s = f.s * g;   // paper pops in and shrinks away
      f.yaw += f.spin * dt;
      _e.set(-Math.PI / 2 + 0.08 * Math.sin(time * 1.3 + f.bob), f.yaw, 0.06 * Math.sin(time * 1.1 + f.bob)); _q.setFromEuler(_e);
      _m.compose(_p.set(f.x, 0.009 + 0.002 * Math.sin(time * 1.7 + f.bob), f.z), _q, _s.set(s, s * 1.15, s));
      const m = mesh[f.kind], i = idx[f.kind]++; if (i < m.count) m.setMatrixAt(i, _m);
    }
    for (const [k, m] of Object.entries(mesh)) { for (let i = idx[k]; i < m.count; i++) m.setMatrixAt(i, ZERO); m.instanceMatrix.needsUpdate = true; m.visible = idx[k] > 0; }
    return pool.filter((q) => q.live).length;
  }
  // butterflies: loops over their bed with a seeded rhythm; every few seconds one settles on the flowers with slow wing
  // beats, then lifts off again (papertrails life.js: ambient life tied to anchors, scene-assembly.md §6)
  function butterflies(time, px, pz, night, wet) {
    const B = DRIFT.butterflies; let n = 0, nb = 0; stats.bflyClusters = 0;
    if (night < 0.3 && !wet) {        // round 9 (user: "butterflies when it is not raining")
      for (const cl of world.flowerClusters(px, pz, B.clusters)) {
        stats.bflyClusters++;
        // round 9: the spring wood qualifies more often (longer windows); rainforest butterflies are bigger (morpho-like)
        const sp = cl.b === 5, jg = cl.b === 4;
        const rc = mulberry32(cl.id * 17 + seed * 3), P = B.period[0] + rc() * (B.period[1] - B.period[0]), W = (B.window[0] + rc() * (B.window[1] - B.window[0])) * (sp ? 1.8 : 1), off = rc() * P;
        if (sp) for (let j = 0; j < DRIFT.bees.per[0] + (cl.id & 1) * 2 && nb < DRIFT.bees.max; j++) {   // bees buzz over spring clusters (always, by day, no rain)
          const r = mulberry32(cl.id * 13 + j)(), Bz = DRIFT.bees, t = time * (2.2 + r) + j * 2.1, x = cl.x + Bz.loop * Math.sin(t) + 0.05 * Math.sin(t * 7.3), z = cl.z + Bz.loop * 0.7 * Math.sin(t * 1.4 + r * 5), y = Bz.height[0] + (Bz.height[1] - Bz.height[0]) * (0.5 + 0.5 * Math.sin(t * 0.9 + r * 4));
          _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, 0.38, 0.2 * Math.sin(t * 9))), _s.set(Bz.size * 0.62, Bz.size * 0.62, 1)); bees.setMatrixAt(nb++, _m); }
        let tw = (time + off) % P; const win = Math.floor((time + off) / P); if (FORCE) tw = W * 0.5 + (time % 8) * 0.01;   // ?bfly=1: review aid, every window open
        if (tw > W) continue;                                                                               // outside its window: no butterflies
        const rw = mulberry32(cl.id * 31 + win * 7 + seed), count = 1 + Math.floor(rw() * 3);
        // arrive by lifting off the flowers, leave by settling back and shrinking away (paper: no fading)
        const life = Math.min(1, tw / B.ease, (W - tw) / B.ease);
        for (let j = 0; j < count && n < B.max; j++) {
          const r = rw(), r2 = rw(), tint = jg ? [0.35, 0.6, 1] : B.tints[Math.floor(rw() * B.tints.length)], sp = (B.span[0] + rw() * (B.span[1] - B.span[0])) * (jg ? 1.35 : 1);
          const cyc = B.cycle[0] + r * (B.cycle[1] - B.cycle[0]), u = ((time + r2 * 20) % cyc) / cyc, rest = (B.rest[0] + r2 * (B.rest[1] - B.rest[0])) / cyc, landed = u > 1 - rest;
          const bx = cl.x + (r - 0.5) * 0.3, bz = cl.z + (r2 - 0.5) * 0.3;
          const fly = (t) => ({ x: bx + B.loop * Math.sin(t * 0.9 + r * 9) + 0.1 * Math.sin(t * 2.3 + j), z: bz + B.loop * 0.8 * Math.sin(t * 1.3 + r * 5) * Math.cos(t * 0.5 + j), y: B.height[0] + (B.height[1] - B.height[0]) * (0.5 + 0.5 * Math.sin(t * 1.7 + r * 3)) });
          let k = landed ? Math.min(1, (u - (1 - rest)) * cyc / 0.4, (1 - u) * cyc / 0.4) : 0; k = Math.max(k, 1 - life);   // also "landed" while arriving / leaving
          const a = fly(time), b = fly(time + 0.05), x = a.x + (bx - a.x) * k, z = a.z + (bz - a.z) * k, y = a.y + (0.07 - a.y) * k;
          const heading = Math.atan2(b.x - a.x, b.z - a.z), beat = Math.sin(time * (landed && k > 0.9 ? 2.2 : B.flap) + r * 30), s2 = sp * Math.min(1, life * 1.6);
          if (s2 < 1e-3) continue;
          const sh = Math.sin(heading), ch = Math.cos(heading);
          _m.makeBasis(_p.set(-ch, 0, sh).multiplyScalar(s2 * (0.95 - 0.25 * beat)), new THREE.Vector3(sh, 0, ch).multiplyScalar(s2 * 0.9), new THREE.Vector3(0, s2 * (0.6 + 1.9 * (0.5 + 0.5 * beat)), 0));
          _m.setPosition(x, y + 0.025 * Math.sin(time * 5 + r * 7) * (1 - k), z); flies.setMatrixAt(n, _m); flies.instanceColor.setXYZ(n, tint[0], tint[1], tint[2]); n++;
        }
      }
    }
    for (let i = n; i < flies.count; i++) flies.setMatrixAt(i, ZERO); flies.instanceMatrix.needsUpdate = true; flies.instanceColor.needsUpdate = true; flies.visible = n > 0;
    for (let i = nb; i < bees.count; i++) bees.setMatrixAt(i, ZERO); bees.instanceMatrix.needsUpdate = true; bees.visible = nb > 0; stats.bees = nb;
    return n;
  }
  return {
    stats, meshes: { leaves, leaves2, flakes, flies, petalsW, bees },
    update(dt, time, px, pz, night, wet = false) { stats.floaters = floaters(dt, time, px, pz); stats.butterflies = butterflies(time, px, pz, night, wet); },
    reset() { for (const f of pool) f.live = false; },
  };
}
