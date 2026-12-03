// Traveller (card puppet), creatures (data-driven archetypes) and paper scraps.
// scenewright-procedural characters.md §1 (gait phase from distance), §5 (flat cards: paper flip, pop-in), §6 (card puppet,
// parts never cut through each other); scenewright-animation game-feel.md §4 (calm toy style), secondary.md §5 (settle spring,
// hanging lantern pendulum); scenewright-gameplay creatures-ai.md, feedback.md.
import * as THREE from 'three';
import { makeGait, gaitAdvance, gaitSettle, gaitLegs, makeSettle, settleStep, makePendulum, pendulumStep, pendulumKick } from './lib/motion-feel.js';
import { creatureReact, fleeTarget, ARCHETYPES, mulberry32 } from './lib/game-core.js';
import { hash2 } from './lib/wfc.js';
import { rectUV } from './prints.js';
import { GeoBuilder, card, T, CAM_YAW, hOf } from './world.js';

export const H = 0.5;   // traveller height
const DEG = Math.PI / 180;

function part(name, x0, x1, y0, y1) { const b = new GeoBuilder(); b.quad([x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 0, 1], rectUV(name)); return b.build(); }
/** Sub-rectangle of an atlas rect (fractions of its width / height). */
const sub = (r, x0, x1, y0, y1) => ({ ...r, u0: r.u0 + (r.u1 - r.u0) * x0, u1: r.u0 + (r.u1 - r.u0) * x1, v0: r.v0 + (r.v1 - r.v0) * y0, v1: r.v0 + (r.v1 - r.v0) * y1 });
/**
 * A folded paper box, centred on x / z, from y0 to y1, faces printed separately (papercraft: folded boxes for things seen
 * from every side). Side prints read front-to-the-right on the -x face and are mirrored on the +x face, so a profile
 * looks the way it walks. `top` may be null (hidden under another part).
 */
function paperBox(w, d, y0, y1, { front, back, side, top = null }) {
  const b = new GeoBuilder(), x = w / 2, z = d / 2;
  b.quad([-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z], [0, 0, 1], front);
  b.quad([x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z], [0, 0, -1], back);
  b.quad([x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z], [1, 0, 0], side, 0, true);
  b.quad([-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z], [-1, 0, 0], side);
  if (top) b.quad([-x, y1, z], [x, y1, z], [x, y1, -z], [-x, y1, -z], [0, 1, 0], top);
  return b.build();
}
function hatGeo() {   // a flat round brim and a four-sided paper cone
  const b = new GeoBuilder(), br = rectUV('hat_brim'), sd = rectUV('hat_side'), R = 0.13, y = 0.0, a = 0.07, top = 0.15, um = (sd.u0 + sd.u1) / 2;
  b.quad([-R, y, R], [R, y, R], [R, y, -R], [-R, y, -R], [0, 1, 0], br);
  const c = [[-a, a], [a, a], [a, -a], [-a, -a]];
  for (let k = 0; k < 4; k++) { const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4], nx = (x0 + x1) / 2, nz = (z0 + z1) / 2, l = Math.hypot(nx, nz, a * 0.45); b.tri([x0, y + 0.002, z0], [x1, y + 0.002, z1], [0, top, 0], [nx / l, 0.45 * a / l, nz / l], [sd.u0, sd.v0, sd.u1, sd.v0, um, sd.v1]); }
  return b.build();
}

/**
 * The traveller: a paper puppet of folded boxes that TURNS in 3D toward where it walks (papertrails' traveller:
 * group.rotation.y = smoothed heading, roll into turns from the yaw rate), so walking north shows the back, south the
 * face, east / west the profile. Motion is rotation only: legs and arms swing on hinge pivots, one small hop per step,
 * waddle, twist, a lean that rocks back once on stopping, the lantern a lagging pendulum. Numbers follow papertrails'
 * src/core/config/player.js (MIT) scaled to H = 0.5.
 */
export function createTraveller(mat) {
  const root = new THREE.Group(), rig = new THREE.Group(); root.add(rig);
  const mk = (geo, x, y, z, parent = rig) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const limb = rectUV('limb'), arm = sub(rectUV('arm'), 0.36, 0.64, 0.02, 0.98);
  const legGeo = paperBox(0.046, 0.046, -0.17, 0, { front: limb, back: limb, side: limb });
  const armGeo = paperBox(0.04, 0.04, -0.15, 0.005, { front: arm, back: arm, side: arm });
  const legL = mk(legGeo, -0.042, 0.17, 0), legR = mk(legGeo, 0.042, 0.17, 0);
  const body = mk(paperBox(0.19, 0.11, 0.15, 0.33, { front: rectUV('body_box'), back: rectUV('body_back'), side: rectUV('body_side'), top: rectUV('body_back') }), 0, 0, 0);
  const armL = mk(armGeo, -0.122, 0.32, 0), armR = mk(armGeo, 0.122, 0.32, 0);
  const head = mk(paperBox(0.15, 0.13, 0.335, 0.475, { front: rectUV('face'), back: rectUV('head_back'), side: rectUV('head_side'), top: rectUV('head_top') }), 0, 0, 0);
  const hat = mk(hatGeo(), 0, 0.478, 0);
  const lantern = new THREE.Group(); lantern.position.set(0, -0.15, 0.012); armR.add(lantern);
  const lr = rectUV('lantern'), lb = new GeoBuilder(), lw = 0.07, lh = 0.09;      // a crossed card, readable from every side
  lb.quad([-lw / 2, -lh, 0], [lw / 2, -lh, 0], [lw / 2, 0, 0], [-lw / 2, 0, 0], [0, 0, 1], lr); lb.quad([0, -lh, lw / 2], [0, -lh, -lw / 2], [0, 0, -lw / 2], [0, 0, lw / 2], [1, 0, 0], lr);
  const lamp = mk(lb.build(), 0, 0, 0, lantern);
  const light = new THREE.PointLight(0xffb560, 0, 2.6, 1.4);   // round 5: the lantern lights a pool around him at night light.position.set(0, -0.05, 0.03); lantern.add(light);
  const st = { x: 0, z: 0, vx: 0, vz: 0, gait: makeGait(), settle: makeSettle(), pend: makePendulum(), heading: 0, yawRate: 0, hatY: 0.6 };
  const TURN = 9;   // 1/s: heading eases toward the walking direction (a 90° turn in ~0.25 s)
  return {
    root, st, light, lamp, STEP: 0.32,   // round 5: stride 0.32 u (0.52 H) at 1.0 u/s = 3.1 steps/s (calm cadence, game-feel.md §4)
   
    reset() { Object.assign(st, { gait: makeGait(), settle: makeSettle(), pend: makePendulum(), heading: 0, yawRate: 0 }); },
    /** Pose from the simulation; moved = distance moved this step (after collision); returns footstep list. */
    update(dt, moved, speed, ax, az, night, vx = 0, vz = 0) {
      const steps = moved > 1e-5 ? gaitAdvance(st.gait, moved, this.STEP) : (gaitSettle(st.gait, dt), []);
      for (const s of steps) pendulumKick(st.pend, 4 * DEG, s === 'L' ? 1 : -1);
      // heading: smoothed toward the velocity; yaw rate drives the roll into turns
      if (speed > 0.05) {
        let d = Math.atan2(vx, vz) - st.heading; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
        const dh = d * (1 - Math.exp(-TURN * dt)); st.heading += dh; st.yawRate += (dh / dt - st.yawRate) * (1 - Math.exp(-20 * dt));
      } else st.yawRate *= Math.exp(-8 * dt);
      root.rotation.y = st.heading;
      const ph = st.gait.phase, legs = gaitLegs(ph, 32), k = Math.min(1, speed / 1.0);
      legL.rotation.x = -legs.L * DEG; legR.rotation.x = -legs.R * DEG;           // forward swing = toward +z (local front)
      armL.rotation.x = legs.L * 0.5 * DEG; armR.rotation.x = legs.R * 0.12 * DEG; // the lantern arm barely swings
      settleStep(st.settle, k * 3.5 * DEG, dt);                                     // lean into the walk, rocks back once on stop
      rig.position.y = 0.0167 * Math.abs(Math.sin(ph)) * k;                         // hop 3.3 % of H per step
      rig.rotation.x = st.settle.x;
      rig.rotation.z = Math.max(-4 * DEG, Math.min(4 * DEG, -0.035 * st.yawRate)) + 1.6 * DEG * Math.sin(ph) * k;   // roll + waddle
      rig.rotation.y = 2.2 * DEG * Math.sin(ph) * k;                                // twist
      head.rotation.z = 0.8 * DEG * Math.sin(ph - 1.2) * k; hat.rotation.z = 1.6 * DEG * Math.sin(ph - 1.9) * k;
      const c = Math.cos(st.heading), s = Math.sin(st.heading);                     // acceleration in the puppet's frame
      pendulumStep(st.pend, { x: ax * c - az * s, z: ax * s + az * c }, dt);
      lantern.rotation.x = st.pend.x; lantern.rotation.z = st.pend.z;
      light.intensity = night * 1.1;
      return steps;
    },
  };
}

// ---------------------------------------------------------------- creatures
const KIND = {
  sheep: { arch: 'graze', h: hOf('sheep'), frames: ['sheep0', 'sheep1'], walk: 0.22, flee: 1.2, group: [2, 4], roost: true },
  bird: { arch: 'peck', h: hOf('bird'), frames: ['bird0', 'bird1'], walk: 0.3, flee: 2.2, group: [2, 3] },
  fox: { arch: 'shy', h: hOf('fox'), frames: ['fox0', 'fox1'], walk: 0.3, flee: 2.6, group: [1, 1] },
  hare: { arch: 'shy', h: hOf('hare'), frames: ['hare0', 'hare1'], walk: 0.34, flee: 3.0, group: [1, 2] },
  camel: { arch: 'graze', h: hOf('camel'), frames: ['camel0', 'camel1'], walk: 0.18, flee: 0.9, group: [1, 2] },
  // round 8b: chickens (peck archetype: they scatter when he comes close), white or russet hens in twos and threes, a lone rooster
  hen: { arch: 'peck', h: hOf('hen'), frames: ['hen0', 'hen1'], walk: 0.26, flee: 1.6, group: [2, 3], roost: true },
  henb: { arch: 'peck', h: hOf('hen'), frames: ['henb0', 'henb1'], walk: 0.26, flee: 1.6, group: [1, 2], roost: true },
  rooster: { arch: 'peck', h: hOf('rooster'), frames: ['rooster0', 'rooster1'], walk: 0.24, flee: 1.4, group: [1, 1], roost: true },
  duck: { arch: 'float', h: hOf('duck'), frames: ['duck0', 'duck1'], walk: 0.1, flee: 0.4, group: [1, 1] },
  // round 9 (user: rainforest creatures by day, owls and bats at night; spring creatures): perched kinds sit on the tallest
  // crowns of their tile (perchOn, at perchY of the host's height, a hair in front of it) and only blink or turn their head;
  // owls are nocturnal (hidden by day), parrots, toucans and songbirds roost at night like the farm animals
  duckling: { arch: 'float', h: hOf('duckling'), frames: ['duck0', 'duck1'], walk: 0.1, flee: 0.4, group: [1, 1] },
  frog: { arch: 'shy', h: hOf('frog'), frames: ['frog0', 'frog1'], walk: 0.2, flee: 1.6, group: [1, 1] },
  rabbit: { arch: 'shy', h: hOf('rabbit'), frames: ['rabbit0', 'rabbit1'], walk: 0.3, flee: 2.6, group: [1, 1], roost: true },
  lamb: { arch: 'graze', h: hOf('lamb'), frames: ['sheep0', 'sheep1'], walk: 0.24, flee: 1.3, group: [1, 2], roost: true },
  parrot: { arch: 'perch', h: hOf('parrot'), frames: ['parrot0', 'parrot1'], group: [1, 1], roost: true, perch: { on: ['jgiant', 'jtree', 'jtree2', 'papaya', 'banana'], y: [0.55, 0.78] } },
  toucan: { arch: 'perch', h: hOf('toucan'), frames: ['toucan0', 'toucan1'], group: [1, 1], roost: true, perch: { on: ['jgiant', 'jtree', 'jtree2', 'papaya'], y: [0.55, 0.78] } },
  owl: { arch: 'perch', h: hOf('owl'), frames: ['owl0', 'owl1'], group: [1, 1], nocturnal: true, perch: { on: ['jgiant', 'jtree', 'jtree2'], y: [0.45, 0.62] } },
  songbird: { arch: 'perch', h: hOf('songbird'), frames: ['songbird0', 'songbird1'], group: [1, 1], roost: true, perch: { on: ['cherry', 'cherryw', 'peach', 'magnolia', 'sprtree'], y: [0.5, 0.72] } },
};
// ducks (gameplay creatures-ai.md "float" + papertrails' bank ducks): distances in hero heights
const DUCK = { slideAt: 2.4, fleeAt: 1.4, keep: 1.6, slideT: 0.7, sink: 0.022, paddle: 0.16 };   // keep: pond ducks stay this far from a wader (round 4b)
export function createCreatures(mat, scene, world, seed) {
  const geos = {}; for (const k in KIND) geos[k] = KIND[k].frames.map((f) => card(f, KIND[k].h));
  const live = new Map();       // tile key -> creatures
  const all = [];
  const mkMesh = (kind) => { const m = new THREE.Mesh(geos[kind][0], mat); m.castShadow = true; m.receiveShadow = true; m.rotation.y = CAM_YAW; scene.add(m); return m; };
  function spawnDucks(st, kind, list) {
    const rnd = mulberry32(hash2(st.wx, st.wz, seed + 913)), base = { kind: 'duck', K: KIND.duck, s: { state: 'idle', t: 0, dur: 2, cool: 0 }, pop: 0, frame: 0, frameT: 0, rnd, vx: 0, peck: rnd() * 3 };
    if (kind === 'ducks' && st.pond) {
      const P = st.pond, nf = P.kind === 'oasis' ? 1 : 1 + Math.floor(rnd() * 2), nb = P.kind === 'oasis' ? 0 : st.biome === 5 ? Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 2);   // round 9: fewer bank ducks where ducklings paddle
      for (let i = 0; i < nf + nb; i++) {
        const a = rnd() * Math.PI * 2, bank = i >= nf, c = { ...base, s: { ...base.s }, m: mkMesh('duck'), pond: P, mode: bank ? 'bank' : 'float', ang: a, rad: bank ? P.r + 0.11 : P.r * (0.4 + rnd() * 0.3), om: (0.1 + rnd() * 0.08) * (rnd() < 0.5 ? -1 : 1), ph: rnd() * 6, faceK: 1, slideT: 0 };
        c.x = P.x + Math.cos(a) * c.rad; c.z = P.z + Math.sin(a) * c.rad * 0.95; list.push(c); all.push(c);
      }
      // round 9 (user: "ducklings with a mother duck on the spring ponds"): 3-4 ducklings paddle in a line behind the first
      // floating duck, each following the one before it
      if (st.biome === 5 && list.length) { let lead = list.find((d) => d.mode === 'float'); const n = 2 + Math.floor(rnd() * 2);
        for (let i = 0; lead && i < n; i++) { const d = { ...base, kind: 'duck', K: KIND.duckling, s: { ...base.s }, m: mkMesh('duckling'), pond: P, mode: 'follow', lead, x: lead.x - 0.06, z: lead.z, ph: rnd() * 6, faceK: 1 }; list.push(d); all.push(d); lead = d; } }
    } else if (kind === 'rivduck') {
      const n = 1 + Math.floor(rnd() * 2);
      for (let i = 0; i < n; i++) {
        let x = 0, z = 0, ok = false; for (let k = 0; k < 12 && !ok; k++) { x = (st.wx + 0.15 + rnd() * 0.7) * T; z = (st.wz + 0.15 + rnd() * 0.7) * T; ok = world.waterAt(x, z) && !world.onBridge(x, z); }
        if (!ok) continue;
        const a = rnd() * Math.PI * 2, c = { ...base, s: { ...base.s }, m: mkMesh('duck'), river: true, mode: 'float', x, z, dx: Math.cos(a), dz: Math.sin(a), ph: rnd() * 6, faceK: 1 };
        list.push(c); all.push(c);
      }
    }
  }
  /** Ducks: float in slow arcs (pond) or drift and turn back at the bank (river), paddle away when he comes close; bank
   *  ducks slide into the water (a short dip) when he gets near, then float. The card sinks a little: the page hides the
   *  lower body, which reads as a waterline. */
  function updateDuck(c, dt, px, pz, t) {
    const dP = Math.hypot(c.x - px, c.z - pz) / H; let vx = 0, y = -DUCK.sink + 0.006 * Math.sin(t * 2.1 + c.ph);
    if (c.mode === 'follow') {        // round 9: a duckling keeps ~0.09 units behind the one it follows (a paddling line)
      const L = c.lead, dx = L.x - c.x, dz = L.z - c.z, d = Math.hypot(dx, dz), gap = 0.09, stp = d > gap ? Math.min(d - gap, (DUCK.paddle * 1.4) * dt + (d - gap) * dt * 2) : 0;
      if (d > 1e-6 && stp > 0) { const nx = c.x + (dx / d) * stp, nz = c.z + (dz / d) * stp; vx = (nx - c.x) / dt; c.x = nx; c.z = nz; }
      y = -DUCK.sink * 0.55 + 0.004 * Math.sin(t * 3.1 + c.ph); c.m.geometry = geos.duckling[0];
    } else if (c.mode === 'bank') {
      y = 0.004; c.peck += dt; c.m.geometry = geos.duck[(c.peck % 2.6) < 0.5 ? 1 : 0];
      if (dP < DUCK.slideAt) { c.mode = 'slide'; c.slideT = 0; }
    } else if (c.mode === 'slide') {
      c.slideT += dt; const u = Math.min(1, c.slideT / DUCK.slideT), e = u * u * (3 - 2 * u), r0 = c.pond.r + 0.11, r1 = c.pond.r * 0.62;
      const nx = c.pond.x + Math.cos(c.ang) * (r0 + (r1 - r0) * e), nz = c.pond.z + Math.sin(c.ang) * (r0 + (r1 - r0) * e) * 0.95; vx = (nx - c.x) / dt; c.x = nx; c.z = nz;
      y = 0.004 + (-DUCK.sink - 0.012 - 0.004) * Math.sin(Math.PI * Math.min(1, u * 1.2)) * (u < 0.85 ? 1 : 0) + (u >= 0.85 ? -DUCK.sink : 0);
      if (u >= 1) { c.mode = 'float'; c.rad = r1; c.om = 0.22 * (Math.sin(c.ph) < 0 ? -1 : 1); }
      c.m.geometry = geos.duck[0];
    } else if (c.pond) {
      // ponds are wadeable (round 4b): a floating duck glides to the far side when he comes within DUCK.keep hero
      // heights (gently, never a panic), and drifts back to its slow arc a few seconds after he has gone
      c.away = dP < DUCK.keep ? Math.min(1, (c.away || 0) + dt * 1.5) : Math.max(0, (c.away || 0) - dt * 0.2);
      c.ang += c.om * (1 - 0.7 * c.away) * dt; c.rad += ((c.pond.r * (0.45 + 0.15 * Math.sin(t * 0.3 + c.ph))) - c.rad) * Math.min(1, dt * 0.5);
      let tx = c.pond.x + Math.cos(c.ang) * c.rad, tz = c.pond.z + Math.sin(c.ang) * c.rad * 0.95;
      const ax = c.pond.x - px, az = c.pond.z - pz, al = Math.hypot(ax, az);
      if (c.away > 0) {
        const a = (al > 1e-3 ? Math.atan2(az, ax) : c.ph) + 0.55 * Math.sin(c.ph * 3.1), r = c.pond.r * 0.82;   // the far rim, spread per duck
        tx += (c.pond.x + Math.cos(a) * r - tx) * c.away; tz += (c.pond.z + Math.sin(a) * r * 0.95 - tz) * c.away;
      }
      const ddx = tx - c.x, ddz = tz - c.z, dl = Math.hypot(ddx, ddz), stp = Math.min(dl, DUCK.paddle * dt);
      const nx = dl > 1e-6 ? c.x + (ddx / dl) * stp : c.x, nz = dl > 1e-6 ? c.z + (ddz / dl) * stp : c.z; vx = (nx - c.x) / dt; c.x = nx; c.z = nz;
      c.m.geometry = geos.duck[0];
    } else {         // river: drift, turn back at the bank, paddle away from him
      let sp = 0.06; if (dP < DUCK.fleeAt) { const ax = c.x - px, az = c.z - pz, l = Math.hypot(ax, az) || 1; c.dx += (ax / l - c.dx) * dt * 3; c.dz += (az / l - c.dz) * dt * 3; sp = 0.22; }
      const l = Math.hypot(c.dx, c.dz) || 1; c.dx /= l; c.dz /= l;
      const nx = c.x + c.dx * sp * dt, nz = c.z + c.dz * sp * dt;
      if (world.waterAt(nx, nz) && !world.onBridge(nx, nz)) { vx = (nx - c.x) / dt; c.x = nx; c.z = nz; } else { const a = Math.atan2(c.dz, c.dx) + Math.PI * (0.6 + c.rnd() * 0.8); c.dx = Math.cos(a); c.dz = Math.sin(a); }
      c.m.geometry = geos.duck[0];
    }
    const sx = vx * Math.cos(CAM_YAW) - 0 * Math.sin(CAM_YAW);
    if (Math.abs(sx) > 0.01) c.faceK += (Math.sign(sx) - c.faceK) * Math.min(1, dt * 11);
    c.pop = Math.min(1, c.pop + dt / 0.35); const u = c.pop, sc = 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
    c.m.position.set(c.x, y, c.z); c.m.scale.set(-Math.sign(c.faceK || 1) * Math.max(0.1, Math.abs(c.faceK)) * sc, sc, sc);
  }
  function spawnFor(st) {
    const k = st.wx + ',' + st.wz; if (live.has(k)) return;
    const list = [];
    for (const kind of st.spawns) {
      if (kind === 'ducks' || kind === 'rivduck') { spawnDucks(st, kind, list); continue; }
      if (!KIND[kind]) continue;
      if (KIND[kind].perch) {         // round 9: perched birds and owls sit on the crowns of their tile's tallest trees
        const K = KIND[kind], hosts = world.perches(st, K.perch.on), rnd = mulberry32(hash2(st.wx, st.wz, seed + 917 + kind.length)); if (!hosts.length) continue;
        hosts.sort((a, b) => b.h - a.h); const n = Math.min(hosts.length, K.group[0] + Math.floor(rnd() * (K.group[1] - K.group[0] + 1)));
        for (let i = 0; i < n; i++) { const hs = hosts[i], side = (rnd() - 0.5) * 0.55, fy = K.perch.y[0] + rnd() * (K.perch.y[1] - K.perch.y[0]);
          const sx = Math.cos(CAM_YAW), sz = -Math.sin(CAM_YAW), fx = Math.sin(CAM_YAW), fz = Math.cos(CAM_YAW), hw = hs.h * 0.32;   // across the card, toward the camera
          const c = { kind, K, m: mkMesh(kind), x: hs.p.x + sx * side * hw + fx * 0.07, z: hs.p.z + sz * side * hw + fz * 0.07, y: hs.h * fy, host: hs.it, perched: true, s: { state: 'idle', t: 0, dur: 9, cool: 0 }, faceK: rnd() < 0.5 ? -1 : 1, pop: 0, frame: 0, frameT: rnd() * 4, rnd, vx: 0, peck: 0 };
          list.push(c); all.push(c); }
        continue;
      }
      const K = KIND[kind], rnd = mulberry32(hash2(st.wx, st.wz, seed + 911)), n = K.group[0] + Math.floor(rnd() * (K.group[1] - K.group[0] + 1));
      for (let i = 0; i < n; i++) {
        const x = (st.wx + 0.2 + rnd() * 0.6) * T, z = (st.wz + 0.2 + rnd() * 0.6) * T;
        if (world.blockedDry(x, z, 0.08)) continue;
        const m = mkMesh(kind);
        const c = { kind, K, m, x, z, s: { state: 'idle', t: 0, dur: 1 + rnd() * 3, cool: 0 }, faceK: rnd() < 0.5 ? -1 : 1, pop: 0, walkT: 0, frame: 0, frameT: 0, tx: x, tz: z, side: rnd() < 0.5 ? -1 : 1, rnd, vx: 0, peck: 0 };
        list.push(c); all.push(c);
      }
    }
    live.set(k, list);
  }
  function despawnFor(k) { const list = live.get(k); if (!list) return; for (const c of list) { scene.remove(c.m); all.splice(all.indexOf(c), 1); } live.delete(k); }
  let clock = 0;
  function update(dt, px, pz, night) {
    clock += dt;
    for (const [k, st] of world.tiles) if (st.state === 'up' && st.spawns.length && !live.has(k)) spawnFor(st);
    for (const k of [...live.keys()]) if (!world.tiles.has(k)) despawnFor(k);
    for (const c of all) {
      if (c.kind === 'duck') { updateDuck(c, dt, px, pz, clock); continue; }
      if (c.perched) {                // round 9: sit still on the crown; blink / turn the head now and then; hide while the host folds
        const up = c.host.h.a > 1.45, awake = c.K.nocturnal ? night > 0.35 : !(c.K.roost && night > 0.35), show = up && awake;
        c.pop = show ? Math.min(1, c.pop + dt / 0.35) : Math.max(0, c.pop - dt / 0.4); c.m.visible = c.pop > 0; if (!c.m.visible) continue;
        c.frameT -= dt; if (c.frameT <= 0) { c.frame ^= 1; c.m.geometry = geos[c.kind][c.frame]; c.frameT = c.frame ? 0.18 + c.rnd() * 0.5 : 2 + c.rnd() * 4; }
        const u = c.pop, sc = show ? 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2 : u * u * (3 - 2 * u);
        c.m.position.set(c.x, c.y + 0.006 * Math.sin(clock * 1.7 + c.x * 9), c.z); c.m.scale.set(-Math.sign(c.faceK || 1) * sc, sc, sc); continue;
      }
      if (c.K.nocturnal) continue;
      const d = Math.hypot(c.x - px, c.z - pz) / H;    // archetype distances are in traveller heights
      c.s.t += dt; c.s.cool = Math.max(0, c.s.cool - dt);
      if (c.s.state !== 'flee' && c.s.state !== 'walk') {
        const r = creatureReact(c.K.arch, c.s, d, { night: night > 0.5, rnd: c.rnd });
        if (r.state !== c.s.state) { c.s = { ...c.s, state: r.state, t: 0, dur: r.dur ?? 2 }; }
        if (r.state === 'flee' || r.state === 'shuffle') {
          const tgt = fleeTarget(c.x, c.z, px, pz, (r.flee ?? 2) * H, (x, z) => !world.blockedDry(x, z, 0.06), c.side);
          if (tgt) { c.tx = tgt.x; c.tz = tgt.z; c.s.state = 'flee'; c.s.t = 0; c.speed = r.state === 'shuffle' ? c.K.walk * 1.5 : c.K.flee; }
          else { c.s.state = 'idle'; c.s.dur = 1; }
        } else if (r.state === 'walk') {
          const a = c.rnd() * Math.PI * 2, x = c.x + Math.cos(a) * 0.5, z = c.z + Math.sin(a) * 0.4;
          if (!world.blockedDry(x, z, 0.06)) { c.tx = x; c.tz = z; c.speed = c.K.walk; } else c.s.state = 'idle';
        }
      }
      let moving = false;
      if (c.s.state === 'flee' || c.s.state === 'walk') {
        let dx = c.tx - c.x, dz = c.tz - c.z; const L = Math.hypot(dx, dz);
        if (L < 0.03 || c.s.t > 6) { c.s = { ...c.s, state: 'idle', t: 0, dur: 2 + c.rnd() * 4, cool: 2.5 }; }
        else {
          if (c.kind === 'fox' && c.s.state === 'flee') { const zig = Math.sign(Math.sin(13 * c.s.t)) * 0.25; const nx = -dz / L, nz = dx / L; dx += nx * zig * L; dz += nz * zig * L; }
          const l2 = Math.hypot(dx, dz), step = Math.min(L, c.speed * dt), nx = c.x + (dx / l2) * step, nz = c.z + (dz / l2) * step;
          if (!world.blockedDry(nx, nz, 0.05)) { c.vx = (nx - c.x) / dt; c.x = nx; c.z = nz; moving = true; } else c.s = { ...c.s, state: 'idle', t: 0, dur: 1.5 };
        }
      }
      // paper flip toward the travel direction; two walk frames, at most ~9 swaps/s; pop-in with a small overshoot
      if (moving && Math.abs(c.vx) > 0.02) c.faceK += (Math.sign(c.vx) - c.faceK) * Math.min(1, dt * 11);
      c.frameT += dt; if (moving && c.frameT > 1 / 8) { c.frameT = 0; c.frame ^= 1; c.m.geometry = geos[c.kind][c.frame]; }
      if (!moving && c.K.arch === 'peck' && c.s.state === 'idle') { c.peck += dt; c.m.geometry = geos[c.kind][(c.peck % 1.4) < 0.25 ? 1 : 0]; }   // hens peck while idle (round 8b)
      // round 8b (user: "at night there are no sheep"): day animals (sheep, chickens) go in for the night: after dusk they
      // shrink away like paper folding into the page (scale to 0, no fade), and pop back up in the morning; foxes and
      // hares roam at night, ducks stay on the water
      const away = c.K.roost && night > 0.35;
      if (away) { c.pop = Math.max(0, c.pop - dt / 0.6); if (c.pop === 0) { c.m.visible = false; continue; } }
      else { c.m.visible = true; c.pop = Math.min(1, c.pop + dt / 0.35); }
      const u = c.pop, sc = away ? u * u * (3 - 2 * u) : 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
      const hop = moving ? Math.abs(Math.sin(c.s.t * (c.s.state === 'flee' ? 16 : 9))) * 0.02 : 0;
      c.m.position.set(c.x, 0.004 + hop, c.z); c.m.scale.set(-Math.sign(c.faceK || 1) * Math.max(0.1, Math.abs(c.faceK)) * sc, sc, sc);
    }
  }
  return { update, all, live, reset() { for (const k of [...live.keys()]) despawnFor(k); clock = 0; } };
}

// ---------------------------------------------------------------- scraps
export function createScraps(mat, scene, world, save, onPick) {
  const geo = card('scrap', 0.17), live = new Map(), flying = [];
  function update(dt, t, px, pz, hatY) {
    for (const [k, st] of world.tiles) {
      if (st.state !== 'up' || !st.spawns.includes('scrap') || live.has(k) || save.data.collected.includes(k)) continue;
      const rnd = mulberry32(hash2(st.wx, st.wz, 4242)); let x = 0, z = 0, ok = false;
      for (let i = 0; i < 8 && !ok; i++) { x = (st.wx + 0.25 + rnd() * 0.5) * T; z = (st.wz + 0.25 + rnd() * 0.5) * T; ok = !world.blockedDry(x, z, 0.1); }
      if (!ok) continue;
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; scene.add(m); live.set(k, { m, x, z, k, born: t });
    }
    for (const [k, s] of live) {
      if (!world.tiles.has(k)) { scene.remove(s.m); live.delete(k); continue; }
      const pop = Math.min(1, (t - s.born) / 0.35), sc = 1 + 2.4 * (pop - 1) ** 3 + 1.4 * (pop - 1) ** 2;
      s.m.position.set(s.x, 0.06 + 0.03 * Math.sin(t * 2 + s.x), s.z); s.m.rotation.y = 0.5 * Math.sin(t * 0.9 + s.z); s.m.scale.setScalar(sc);
      if (Math.hypot(s.x - px, s.z - pz) < 0.3) { live.delete(k); save.data.collected.push(k); save.data.count++; save.touch(); flying.push({ ...s, t0: t, x0: s.x, z0: s.z }); onPick(save.data.count); }
    }
    for (let i = flying.length - 1; i >= 0; i--) {      // fly to above the hat in 0.7 s with a hop and 2.5 turns
      const f = flying[i], u = Math.min(1, (t - f.t0) / 0.7), e = u * u * (3 - 2 * u);
      f.m.position.set(f.x0 + (px - f.x0) * e, 0.06 + (hatY + 0.12 - 0.06) * e + 0.5 * Math.sin(Math.PI * u) * 0.6, f.z0 + (pz - f.z0) * e);
      f.m.rotation.y = u * Math.PI * 5; f.m.scale.setScalar(1 - 0.6 * e);
      if (u >= 1) { scene.remove(f.m); flying.splice(i, 1); }
    }
  }
  return { update, live, reset() { for (const s of live.values()) scene.remove(s.m); live.clear(); for (const f of flying) scene.remove(f.m); flying.length = 0; } };
}
