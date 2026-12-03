// Ambient life: weather (drifting paper leaves, paper snow, thin rain streaks) and flocks of creased-card birds.
// Every position is a pure function of sim time wrapped in a box around the traveller, so frame-exact captures
// (__renderAt) and live play agree and nothing is allocated per frame. Two draw calls: the active weather bits and the
// flock (which also casts real shadows). Design and numbers adapted from papertrails' src/life/life.js and
// src/core/config/life.js (MIT, (c) 2026 Shikhar), scaled to this world (H = 0.5, papertrails H = 0.6).
import * as THREE from 'three';
import { rectUV } from './prints.js';
import { GeoBuilder, RATIO, HERO_H } from './world.js';
import { hash2 } from './lib/wfc.js';

const TAU = Math.PI * 2, HALF_PI = Math.PI / 2;
const h01 = (a, b, c) => hash2(a | 0, b | 0, c) / 4294967296;
const mix = ([a, b], t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const WEATHERS = ['clear', 'leaves', 'snow', 'rain', 'petals', 'drizzle'];   // round 9: blossom petals and a light spring drizzle
// fallers: size (world units), fall (units/s), sway, tumble (rad/s), land (s resting on the page), wind
const CFG = {
  box: { w: 15, d: 14, h: 3.8, ahead: 1.6 },          // wrap box around the frame centre (the frame sees ~2 units more ahead)
  wind: [0.94, 0.34],
  leaves: { n: 46, size: [0.1, 0.16], fall: [0.36, 0.6], sway: 0.3, tumble: 1.5, land: 7, wind: 0.45, colors: [[1, 1, 1], [0.86, 0.62, 0.5], [1, 0.9, 0.62], [0.78, 0.5, 0.4]] },
  // round 9b (user: "not snowflakes but something grey like ash"): white six-armed flakes facing the camera, slower, a few
  // big ones; unlit bit material (look.js makeBitMaterial) instead of the card material whose foot AO browned them
  snow: { n: 380, size: [0.05, 0.085], big: 0.15, bigK: 2.0, fall: [0.3, 0.52], sway: 0.2, tumble: 0.9, land: 0.9, wind: 0.2, colors: [[1, 1, 1], [0.95, 0.97, 1.0], [1, 1, 0.99]] },
  // round 9b (user: "no raindrops visible"): streaks 1.6 px wide on screen (rainMat), stretched along the fall
  rain: { n: 700, len: [0.22, 0.4], alpha: [0.5, 0.85], fall: [5.4, 6.6], land: 0.12, wind: 1.1 },
  // round 9 (user: "blossom petals drifting in the air" in the spring wood): slower than leaves, more sway, pink and white
  // round 9b (user: "not petals, more like leaves"): cherry-petal print, tinted pink or white per instance, tumbling over
  // two axes so the paler back shows (flip), slower and swayier than leaves
  petals: { n: 110, size: [0.07, 0.11], fall: [0.18, 0.32], sway: 0.5, tumble: 2.4, flip: true, land: 6, wind: 0.6, colors: [[1, 0.8, 0.87], [1, 0.9, 0.93], [1, 0.98, 0.98], [0.98, 0.72, 0.82], [1, 0.95, 0.96]] },
  drizzle: 0.3,   // share of the rain streaks drawn in a spring drizzle (shorter, thinner)
  // round 9 (user: "bats at night" in the rainforest): looping flitters at 0.9-1.8 units, a creased card each
  bats: { n: 7, wing: RATIO.batFlight * HERO_H / 2, flap: 11, h: [0.9, 1.8], loop: [0.8, 1.6], speed: [1.1, 1.8] },
  // birds fly just above the treetops (papertrails: higher up they leave the tilt-shift focus and blur away entirely)
  birds: { flocks: 1, size: 5, minN: 3, gap: [60, 90], first: [6, 20], cross: 15, span: 26, height: 1.85, wing: RATIO.birdFlight * HERO_H / 2, flap: 7.5 },   // round 5: wing = half-span from the ratio table (was 0.17 = 0.55 H span)   // round 4b: one flock at a time, every 60-90 s (user: too dense)
};

function quadGeo(name) {   // a unit card in the XY plane (centre at origin), atlas UVs baked in
  const b = new GeoBuilder(), r = rectUV(name);
  b.quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0], [0, 0, 1], r);
  return b.build();
}
/** One creased card per bird (papertrails `creasedQuad`): the crease along local y is the body, the wing tips sit at
 *  z = b; scaling z by the wing beat folds the wings up and down. */
function creasedGeo(name) {
  const r = rectUV(name), b = 0.16, um = (r.u0 + r.u1) / 2, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, b, 0, -0.5, 0, 0, 0.5, 0, -0.5, 0.5, b, 0, -0.5, 0, 0.5, -0.5, b, 0.5, 0.5, b, 0, 0.5, 0], 3));
  const nx = 0.305, nz = 0.952;
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz, -nx, 0, nz, -nx, 0, nz, -nx, 0, nz, -nx, 0, nz], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([r.u0, r.v0, um, r.v0, um, r.v1, r.u0, r.v1, um, r.v0, r.u1, r.v0, r.u1, r.v1, um, r.v1], 2));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(8), 1));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); geo.computeBoundingSphere();
  return geo;
}

/** A unit card with aGlow = 1 (fireflies: their glass-key print glows at night through the card shader's window mask). */
function glowQuad(name) { const g = quadGeo(name); g.getAttribute('aGlow').array.fill(1); return g; }

export function createLife({ cardMat, fxMat = cardMat, glowMat = null, bitMat = fxMat, flakeMat = fxMat, rainMat = cardMat, scene, seed = 1, firstFlock = null }) {
  const mk = (geo, n, shadow = false, mat = cardMat) => {
    const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = false; m.count = n;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    m.visible = false; scene.add(m); return m;
  };
  const leaves = mk(quadGeo('leafbit'), CFG.leaves.n), leaves2 = mk(quadGeo('leafbit2'), Math.round(CFG.leaves.n / 3));
  const snow = mk(quadGeo('snowbit'), CFG.snow.n, false, flakeMat), rain = mk(quadGeo('rainbit'), CFG.rain.n, false, rainMat), petals = mk(quadGeo('petalbit'), CFG.petals.n, false, bitMat);
  rain.renderOrder = 2;
  const bats = mk(creasedGeo('bat'), CFG.bats.n, true); bats.visible = true;
  const FB = CFG.birds.flocks * CFG.birds.size, birds = mk(creasedGeo('wing'), FB, true); birds.visible = true;
  // round 7 (user: lively details): chimney smoke as paper puffs (6 per chimney, 10 chimneys), fireflies over farm and pine
  // at night; both pure functions of time like the weather, one draw call each
  const PUFFS = 8, smoke = mk(quadGeo('puff'), PUFFS * 10, false, fxMat); smoke.visible = true;
  // round 8 (user: fireflies as floating glowing dots, no insect drawn): an additive soft dot per firefly (look.js makeGlowDotMaterial)
  const FLIES = 36, flies = mk(glowMat ? quadGeo('firefly') : glowQuad('firefly'), FLIES, false, glowMat || fxMat); flies.visible = true;
  for (const [m, cfg] of [[leaves, CFG.leaves], [leaves2, CFG.leaves], [snow, CFG.snow], [petals, CFG.petals]]) for (let i = 0; i < m.count; i++) { const c = cfg.colors[i % cfg.colors.length]; m.instanceColor.setXYZ(i, ...c); }
  const R = new Float32Array(2048 * 6); for (let i = 0; i < R.length; i++) R[i] = h01(i, 17, seed + 3);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const put = (m, i, x, y, z, yaw, pitch, roll, sx, sy, sz = 1) => { _e.set(pitch, yaw, roll); _q.setFromEuler(_e); _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)); m.setMatrixAt(i, _m); };
  const hide = (m, i) => m.setMatrixAt(i, ZERO);
  const state = { mode: 'clear', stats: { birds: 0, bits: 0 } };

  // a piece fades in at the box edges so the wrap never pops
  const edgeK = (dx, dz) => { const e = Math.max(Math.abs(dx) / (CFG.box.w / 2), Math.abs(dz) / (CFG.box.d / 2)); return e < 0.86 ? 1 : Math.max(0, (1 - e) / 0.14); };
  function fallers(m, cfg, time, fx, fz, off = 0, spin = 1) {
    const { w: W, d: D, h: H } = CFG.box, [wx, wz] = CFG.wind; let n = 0;
    for (let j = 0; j < m.count; j++) {
      const i = j + off, r = (i * 6) % (R.length - 6), fall = mix(cfg.fall, R[r]), tFall = H / fall, period = tFall + cfg.land;
      const ph = time / period + R[r + 1] * 7, cyc = Math.floor(ph), u = (ph - cyc) * period;
      let dx = h01(i, cyc, 11) * W - fx; dx -= W * Math.round(dx / W);
      let dz = h01(i, cyc, 23) * D - fz; dz -= D * Math.round(dz / D);
      const g = edgeK(dx, dz); if (g <= 0) { hide(m, j); continue; }
      const size = mix(cfg.size, R[r + 2]) * g * (cfg.big && R[r + 5] < cfg.big ? cfg.bigK : 1);
      if (u < tFall) {
        const rem = tFall - u, y = rem * fall, sw = Math.sin(time * (0.8 + R[r + 3]) + R[r + 4] * TAU) * cfg.sway * Math.min(1, y);
        const px = fx + dx - wx * cfg.wind * rem - wz * sw, pz = fz + dz - wz * cfg.wind * rem + wx * sw, s = size * smooth(0, 0.6, u);
        const pitch = cfg.flip ? R[r + 3] * TAU + time * cfg.tumble * (0.55 + 0.6 * R[r + 5]) * spin : -HALF_PI + 0.8 * Math.sin(time * cfg.tumble * 0.9 + R[r + 3] * TAU);   /* petals flip over (both shades show) */
        put(m, j, px, y + 0.03, pz, R[r + 4] * TAU + time * cfg.tumble * (0.5 + R[r + 5]) * spin, pitch, sw * 1.4, s, s * 1.15);
      } else {
        const s = size * (1 - smooth(0.55, 1, (u - tFall) / cfg.land));
        put(m, j, fx + dx, 0.012 + R[r + 5] * 0.006, fz + dz, R[r + 4] * TAU, -HALF_PI + (R[r + 3] - 0.5) * 0.3, 0, s, s * 1.15);
      }
      n++;
    }
    m.instanceMatrix.needsUpdate = true; return n;
  }
  // rain (round 9b): each streak's x axis carries its alpha, its y axis the fall direction x streak length (rainMat
  // builds a 1.6 px wide strip on screen from the two ends); a drizzle draws a share of them, shorter and fainter
  const _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3();
  function rainBits(time, fx, fz, frac = 1) {
    const cfg = CFG.rain, { w: W, d: D, h: H } = CFG.box, [wx, wz] = CFG.wind; let n = 0;
    for (let j = 0; j < rain.count; j++) {
      if (j >= rain.count * frac) { hide(rain, j); continue; }
      const r = (j * 6 + 1700) % (R.length - 6), fall = mix(cfg.fall, R[r]), tFall = H / fall, period = tFall + cfg.land;
      const ph = time / period + R[r + 1] * 7, cyc = Math.floor(ph), u = (ph - cyc) * period;
      let dx = h01(j, cyc, 31) * W - fx; dx -= W * Math.round(dx / W);
      let dz = h01(j, cyc, 37) * D - fz; dz -= D * Math.round(dz / D);
      const g = edgeK(dx, dz); if (g <= 0 || u >= tFall) { hide(rain, j); continue; }
      const rem = tFall - u, len = mix(cfg.len, R[r + 2]) * (frac < 1 ? 0.6 : 1), a = mix(cfg.alpha, R[r + 3]) * g * (frac < 1 ? 0.7 : 1);
      _ay.set(wx * cfg.wind, -fall, wz * cfg.wind).normalize();
      _ax.set(1, 0, 0).cross(_ay).normalize(); _az.crossVectors(_ax, _ay);
      _m.makeBasis(_ax.multiplyScalar(a), _ay.multiplyScalar(len), _az);
      _m.setPosition(fx + dx - wx * cfg.wind * rem, rem * fall + len * 0.5, fz + dz - wz * cfg.wind * rem); rain.setMatrixAt(j, _m); n++;
    }
    rain.instanceMatrix.needsUpdate = true; return n;
  }
  // flocks (round 4b): at most one flock in view, a crossing every 60-90 s (seeded gaps), 3-5 birds; the first one
  // comes 6-20 s after start so a short visit still sees one
  const flockStarts = []; { let t = firstFlock ?? mix(CFG.birds.first, h01(0, 0, 11));   // ?flock=<s> (review): first crossing at that time
    for (let k = 0; k < 400; k++) { flockStarts.push(t); t += mix(CFG.birds.gap, h01(k, 1, 13)); } }
  function flocks(time, fx, fz, night, camBack) {
    const cfg = CFG.birds; let n = 0;
    for (let f = 0; f < cfg.flocks; f++) {
      let cyc = 0; while (cyc + 1 < flockStarts.length && flockStarts[cyc + 1] <= time) cyc++;
      const u = time - flockStarts[cyc];
      const active = u >= 0 && u < cfg.cross && (night < 0.5 || f === 0);
      const ang = h01(f, cyc, 5) * TAU, dx = Math.cos(ang), dz = Math.sin(ang), s = u / cfg.cross, along = (s - 0.5) * cfg.span;
      const lat = (h01(f, cyc, 7) - 0.5) * 4 + Math.sin(s * 5 + f) * 0.7, h = cfg.height + 0.3 * f;
      const cx = fx, cz = fz + camBack * h;          // over the traveller as the camera sees it at that height
      const bx = cx + dx * along - dz * lat, bz = cz + dz * along + dx * lat, heading = Math.atan2(dx, dz), nB = cfg.minN + Math.floor(h01(f, cyc, 9) * (cfg.size - cfg.minN + 1));
      for (let j = 0; j < cfg.size; j++) {
        const i = f * cfg.size + j;
        if (!active || j >= nB) { hide(birds, i); continue; }
        const row = (j + 1) >> 1, side = j % 2 ? 1 : -1;     // a loose V
        const gap = cfg.wing / 0.17;   // round 5: the V spacing shrinks with the birds
        const px = bx - dx * row * 0.46 * gap - dz * side * row * 0.38 * gap, pz = bz - dz * row * 0.46 * gap + dx * side * row * 0.38 * gap;
        const py = h + 0.1 * Math.sin(time * 1.3 + j * 1.7), beat = Math.sin(time * cfg.flap + j * 0.9 + f), sp = cfg.wing * 2;
        // basis: x = wing span (across the heading), y = body (along the heading), z = up (the crease depth flaps)
        const sh = Math.sin(heading), ch = Math.cos(heading);
        _m.makeBasis(_p.set(-ch, 0, sh).multiplyScalar(sp * (0.92 - 0.1 * beat)), new THREE.Vector3(sh, 0, ch).multiplyScalar(sp), new THREE.Vector3(0, sp * (1.1 + 2.3 * beat), 0));
        _m.setPosition(px, py, pz); birds.setMatrixAt(i, _m); n++;
      }
    }
    birds.instanceMatrix.needsUpdate = true; return n;
  }
  // smoke: each puff rises ~0.8 units over ~3.4 s, drifts downwind, grows then shrinks away (paper never fades: it pops and
  // shrinks, papercraft motion.md), wobbling a little; greyer and dimmer at night
  function smokeOf(time, tops, night) {
    const [wx, wz] = CFG.wind; let n = 0;
    for (let c = 0; c < 10; c++) for (let j = 0; j < PUFFS; j++) {
      const i = c * PUFFS + j, t = tops[c]; if (!t) { hide(smoke, i); continue; }
      const u = ((time / 3.8 + j / PUFFS + t.seed * 7) % 1 + 1) % 1, rise = 0.04 + 1.0 * u, drift = 0.45 * u * u;
      const s = t.k * (0.07 + 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7) * (u > 0.92 ? (1 - u) / 0.08 : 1);
      if (s <= 0.002) { hide(smoke, i); continue; }
      const wob = 0.04 * Math.sin(time * 1.3 + j * 2.1 + t.seed * 9);
      put(smoke, i, t.x + wx * drift + wob, t.y + rise, t.z + wz * drift - wob * 0.5, 0.38, 0, time * 0.25 + j, s, s * 0.88);
      const g = (0.86 - 0.08 * u) * (1 - 0.45 * night); smoke.instanceColor.setXYZ(i, g, g * 0.98, g * 0.97); n++;
    }
    smoke.instanceMatrix.needsUpdate = true; smoke.instanceColor.needsUpdate = true; return n;
  }
  // fireflies: drift in slow loops 0.15-0.8 units above the page in a box around the frame centre, blink in and out
  function firefliesOf(time, fx, fz, k) {
    let n = 0;
    for (let j = 0; j < FLIES; j++) {
      const r = (j * 6 + 300) % (R.length - 6), W = 9, D = 8;
      const dx = (((R[r] * W + 0.3 * Math.sin(time * 0.31 + R[r + 1] * 9)) - (fx % W) + W * 1.5) % W) - W / 2;
      const dz = (((R[r + 2] * D + 0.3 * Math.cos(time * 0.27 + R[r + 3] * 9)) - (fz % D) + D * 1.5) % D) - D / 2;
      const blink = Math.max(0, Math.sin(time * (0.7 + R[r + 4]) + R[r + 5] * 20)) ** 2, g = edgeK(dx * 15 / W, dz * 14 / D);
      if (k * blink * g < 0.02) { hide(flies, j); continue; }
      // a soft dot of fixed size whose brightness blinks (the glow material reads the instance colour), drifting in loops
      const s = 0.13 * g; flies.instanceColor.setXYZ(j, k * blink * g, 0, 0);
      put(flies, j, fx + dx + 0.12 * Math.sin(time * 0.6 + j * 1.7), 0.15 + 0.65 * R[r + 3] + 0.1 * Math.sin(time * 1.1 + j), fz + dz + 0.1 * Math.cos(time * 0.5 + j), 0.38, 0, 0, s, s); n++;
    }
    flies.instanceMatrix.needsUpdate = true; flies.instanceColor.needsUpdate = true; return n;
  }
  // bats (round 9): each loops a figure-eight around its own point near the frame centre, flapping fast, at night in the
  // rainforest only (k = night x rainforest weight); pure functions of time like the rest
  function batsOf(time, fx, fz, k) {
    const cfg = CFG.bats; let n = 0;
    for (let j = 0; j < cfg.n; j++) {
      const r = (j * 6 + 900) % (R.length - 6); if (k < 0.3 || R[r] > k) { hide(bats, j); continue; }
      const L = mix(cfg.loop, R[r + 1]), sp = mix(cfg.speed, R[r + 2]), t = time * sp / L + R[r + 3] * TAU, cx = fx + (R[r + 4] - 0.5) * 6, cz = fz + (R[r + 5] - 0.5) * 4 - 1.2;
      const x = cx + L * Math.sin(t), z = cz + L * 0.6 * Math.sin(2 * t), y = mix(cfg.h, R[r + 1]) + 0.25 * Math.sin(t * 1.7);
      const vx = L * Math.cos(t), vz = L * 1.2 * Math.cos(2 * t), heading = Math.atan2(vx, vz), beat = Math.sin(time * cfg.flap + j * 1.3), spn = cfg.wing * 2;
      const sh = Math.sin(heading), ch = Math.cos(heading);
      _m.makeBasis(_p.set(-ch, 0, sh).multiplyScalar(spn * (0.9 - 0.15 * beat)), new THREE.Vector3(sh, 0, ch).multiplyScalar(spn * 0.7), new THREE.Vector3(0, spn * (0.8 + 2.4 * beat), 0));
      _m.setPosition(x, y, z); bats.setMatrixAt(j, _m); n++;
    }
    bats.instanceMatrix.needsUpdate = true; return n;
  }
  return {
    get mode() { return state.mode; }, stats: state.stats, CFG, meshes: { smoke, flies, bats },
    /** Round 9: bats over the rainforest at night (k = night x rainforest weight). */
    night(time, fx, fz, k) { state.stats.bats = batsOf(time, fx, fz, k); bats.visible = state.stats.bats > 0; },
    /** Round 7: chimney smoke (tops from world.chimneys) and fireflies (k = night x farm/pine weight). */
    details(time, tops, night, fx, fz, fliesK) { state.stats.puffs = smokeOf(time, tops, night); state.stats.fireflies = firefliesOf(time, fx, fz, fliesK); smoke.visible = state.stats.puffs > 0; flies.visible = state.stats.fireflies > 0; },   // round 9: an empty instanced mesh still costs a draw call: hide it
    setMode(m) { state.mode = WEATHERS.includes(m) ? m : 'clear'; leaves.visible = leaves2.visible = state.mode === 'leaves'; snow.visible = state.mode === 'snow'; rain.visible = state.mode === 'rain' || state.mode === 'drizzle'; petals.visible = state.mode === 'petals'; },
    cycle() { this.setMode(WEATHERS[(WEATHERS.indexOf(state.mode) + 1) % WEATHERS.length]); return state.mode; },
    /** fx, fz: frame centre on the ground; camBack: how far toward the camera a point at height 1 appears (z per unit). */
    update(time, fx, fz, night, camBack) {
      const cz = fz - CFG.box.ahead; let bits = 0;
      if (state.mode === 'leaves') bits = fallers(leaves, CFG.leaves, time, fx, cz) + fallers(leaves2, CFG.leaves, time, fx, cz, 500, -1);
      else if (state.mode === 'snow') bits = fallers(snow, CFG.snow, time, fx, cz, 900);
      else if (state.mode === 'rain') bits = rainBits(time, fx, cz);
      else if (state.mode === 'drizzle') bits = rainBits(time, fx, cz, CFG.drizzle);
      else if (state.mode === 'petals') bits = fallers(petals, CFG.petals, time, fx, cz, 1300);
      state.stats.bits = bits; state.stats.birds = flocks(time, fx, fz, night, camBack); birds.visible = state.stats.birds > 0;
    },
  };
}
