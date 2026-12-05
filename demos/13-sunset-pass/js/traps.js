// Traps on the road (brief §4): spike plates, fire vents in the verge walls, a swinging log on a frame, rolling
// boulders down the switchbacks. world.trapSlots holds the placement data (world.js):
//   { kind: 'spikes', x, z, y, w, d, rot, rattle: 0.6, up: 0.8, period, phase, damage: 12 }
//   { kind: 'fire',   x, z, y, dirX, dirZ, length, every: 3, burn: 1.2, phase, damage: 15 }       (vent in a verge wall)
//   { kind: 'log',    x, z, y, axisX, axisZ, span, height, period: 2.4, amp, damage: 10, knock }  (pendulum over the road)
//   { kind: 'boulders', path: [[x, y, z], ...] top → bottom, every: 4, speed, radius, damage: 20, warn: 1.0 }
// Rules: every trap is telegraphed ≥ 0.5 s by sound and image (spike rattle + glowing holes 0.6 s, vent hiss + glowing
// mouth 0.7 s, the log is always moving and creaks at each end, boulder shadow + rumble 1 s); damage goes through
// game.damageHero(amount, { source: 'trap' }). Against traps the WHOLE roll counts as i-frames (0 – roll.dur, not only
// the 0.05–0.28 s window that blows respect): a roll started at a jet's edge used to take the hit in its first
// 0.05 s, so "rolling through" failed. A contact dodged by a roll stays dodged for the rest of that activation (plus a
// short grace after the roll) — rolling THROUGH is safe, standing in it is not. The log is also dodged by height: a rolling hero is lower than its underside.
// bus 'trap' {kind, x, z, phase: 'warn'|'active'} ; 'trapDodge' {kind}. G.traps[i].state = 'idle'|'warn'|'active'.
// Visuals: code-built parts, one PartBatch per part kind (≤ 9 draw calls), culled by distance from the hero.
import * as THREE from 'three';
import { G, bus, clamp, lerp, sat, smooth, dist2, PI, TAU, HPI } from './state.js';
import { PartBatch, xf, MS, addDebris } from './actors.js';
import { COL } from './look.js';
import { L, mulC } from './soup.js';
import { fxSparks, fxDust, fxGlow, fxRing, fxLight, fxPart, addLightSource } from './fx.js';
import { addTrauma } from './render.js';
import { sfx } from './audio.js';
import { damageHero, damageMonster } from './game.js';
import { markRect, markDisc, markChevron, markDither, markFlame } from './pickups.js';

let preSfxT = -9;
const GRACE = 0.3;                 // s after a dodging roll during which the same activation cannot hit
const HERO_TOP = 1.75, HERO_TOP_ROLL = 0.85;
const DRAW_R = 42, SOUND_R = 30;
let B = null, lastDrawT = 0;
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

// ============================================================================================ build
function buildBatches() {
  const stone = COL.stone, stoneD = COL.stoneD, iron = COL.iron, wood = COL.wood, woodD = COL.woodD;
  B = {
    plate: new PartBatch((S) => {
      S.box(2.1, 0.12, 2.1, 0, 0.04, 0, mulC(stone, 0.95), { l: L.mason, jit: 0.03 });
      for (const s of [-1, 1]) { S.box(2.2, 0.08, 0.1, 0, 0.1, s * 1.05, stoneD, { l: L.mason }); S.box(0.1, 0.08, 2.2, s * 1.05, 0.1, 0, stoneD, { l: L.mason }); }
      for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]) S.box(0.14, 0.05, 0.14, x, 0.14, z, COL.iron, { l: L.metal, rough: 0.45, jit: 0 });   // corner rivets
    }, 6, { shadow: false, rad: 0.8, name: 'trap.plate' }),
    holes: new PartBatch((S) => {
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) S.box(0.2, 0.02, 0.2, (i - 1.5) * 0.45, 0.105, (k - 1.5) * 0.45, [0.55, 0.2, 0.08], { emis: 0.35, jit: 0 });
    }, 6, { shadow: false, rad: 0.8, name: 'trap.holes' }),
    spikes: new PartBatch((S) => {
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
        const x = (i - 1.5) * 0.45, z = (k - 1.5) * 0.45;
        S.cone(0.085, 0.62, x, 0.31, z, mulC(COL.steel, 0.95), { n: 4, l: L.metal, rough: 0.35, jit: 0.04 });
        S.box(0.15, 0.08, 0.15, x, 0.04, z, iron, { l: L.metal, rough: 0.5 });
      }
    }, 6, { shadow: true, rad: 0.8, name: 'trap.spikes' }),
    vent: new PartBatch((S) => {
      // stone housing set into the verge wall, iron mouth facing +z (along the jet)
      S.box(1.1, 1.25, 0.9, 0, 0.62, -0.1, mulC(stone, 0.9), { l: L.mason, jit: 0.04 });
      S.box(1.25, 0.18, 1.0, 0, 1.3, -0.1, stoneD, { l: L.mason });
      S.cyl(0.32, 0.22, 0, 0.6, 0.38, iron, { n: 8, l: L.metal, rough: 0.45, r: [HPI, 0, 0] });
      S.cyl(0.22, 0.05, 0, 0.6, 0.5, COL.black, { n: 8, jit: 0, r: [HPI, 0, 0] });
      for (const s of [-1, 0, 1]) S.box(0.035, 0.42, 0.04, s * 0.12, 0.6, 0.52, mulC(iron, 0.8), { l: L.metal, jit: 0 });
      S.box(0.5, 0.06, 0.06, 0, 0.92, 0.36, mulC(COL.black, 3), { jit: 0 });                              // soot mark
    }, 4, { shadow: true, rad: 0.6, name: 'trap.vent' }),
    mouth: new PartBatch((S) => { S.cyl(0.2, 0.04, 0, 0, 0, [1, 0.45, 0.15], { n: 8, emis: 0.6, jit: 0, r: [HPI, 0, 0] }); }, 4, { shadow: false, rad: 0.2, name: 'trap.mouth' }),
    frame: new PartBatch((S) => {
      // two A-frame posts, a beam across the road (built along local x = across the road), pivot brackets
      for (const s of [-1, 1]) {
        S.seg([s * 3.5, 0, -0.55], [s * 3.5, 4.55, 0], 0.13, 0.11, wood, { n: 6, l: L.wood });
        S.seg([s * 3.5, 0, 0.55], [s * 3.5, 4.55, 0], 0.13, 0.11, wood, { n: 6, l: L.wood });
        S.box(0.5, 0.25, 0.5, s * 3.5, 0.1, 0, mulC(stoneD, 1.1), { l: L.rock });
        S.box(0.08, 0.6, 1.1, s * 3.5, 1.5, 0, woodD, { l: L.wood });
      }
      S.box(7.6, 0.28, 0.3, 0, 4.42, 0, woodD, { l: L.wood });
      for (const s of [-1, 1]) S.box(0.16, 0.2, 0.36, s * 2.0, 4.25, 0, iron, { l: L.metal, rough: 0.45 });
    }, 2, { shadow: true, rad: 2, name: 'trap.frame' }),
    log: new PartBatch((S) => {
      // the log (along local x), bark rings, iron bands where the ropes hold it, a few stubs
      S.cyl(0.32, 5.2, 0, 0, 0, COL.bark, { n: 8, l: L.wood, r: [0, 0, HPI], jit: 0.05 });
      for (const s of [-1, 1]) {
        S.cyl(0.3, 0.04, s * 2.61, 0, 0, mulC(COL.woodL, 1.1), { n: 8, l: L.wood, r: [0, 0, HPI] });
        S.cyl(0.345, 0.12, s * 2.0, 0, 0, iron, { n: 8, l: L.metal, rough: 0.45, r: [0, 0, HPI] });
      }
      for (const [x, a] of [[-1.1, 0.8], [0.4, 2.6], [1.4, 4.5]]) S.cone(0.08, 0.25, x, Math.cos(a) * 0.34, Math.sin(a) * 0.34, COL.bark, { n: 4, l: L.wood, r: [a - HPI, 0, 0] });
    }, 2, { shadow: true, rad: 1.5, name: 'trap.log' }),
    // round 3 (L2): a thick round log: bark in ridges, pale end grain with growth rings, rope wraps where it hangs
    logL2: new PartBatch((S) => {
      const bark = mulC(COL.bark, 0.85), barkL = mulC(COL.bark, 1.25), end = mulC(COL.woodL, 1.15), ring = mulC(COL.wood, 0.8);
      S.cyl(0.44, 5.0, 0, 0, 0, bark, { n: 10, l: L.wood, r: [0, 0, HPI], jit: 0.06 });
      for (let k = 0; k < 7; k++) { const a = k / 7 * TAU + 0.3; S.box(4.7 - (k % 3) * 0.6, 0.07, 0.09, ((k % 2) - 0.5) * 0.2, Math.cos(a) * 0.44, Math.sin(a) * 0.44, barkL, { l: L.wood, r: [a, 0, 0], jit: 0.02 }); }   // bark ridges
      for (const sd of [-1, 1]) {
        S.cyl(0.4, 0.05, sd * 2.51, 0, 0, end, { n: 10, l: L.wood, r: [0, 0, HPI], jit: 0 });
        S.cyl(0.26, 0.06, sd * 2.52, 0, 0, ring, { n: 10, jit: 0, r: [0, 0, HPI] }); S.cyl(0.12, 0.07, sd * 2.53, 0, 0, end, { n: 8, jit: 0, r: [0, 0, HPI] });
        for (const o of [-0.09, 0.09]) S.cyl(0.47, 0.06, sd * 2.0 + o, 0, 0, COL.rope, { n: 10, l: L.cloth, r: [0, 0, HPI], jit: 0 });   // rope wraps
      }
      for (const [x, a] of [[-1.3, 0.8], [0.5, 2.6], [1.5, 4.5]]) S.cone(0.1, 0.28, x, Math.cos(a) * 0.45, Math.sin(a) * 0.45, bark, { n: 4, l: L.wood, r: [a - HPI, 0, 0] });   // branch stubs
    }, 2, { shadow: true, rad: 1.5, name: 'trap.logL2' }),
    rope: new PartBatch((S) => { S.box(0.09, 1, 0.09, 0, -0.5, 0, COL.rope, { l: L.cloth, jit: 0 }); }, 4, { shadow: true, rad: 0.05, name: 'trap.rope' }),
    boulder: new PartBatch((S) => {
      S.rock(1, 0, 0, 0, mulC(COL.stone, 0.95), { sq: 0.95, d: 1, r: [0.3, 0.8, 0.1] });
      S.rock(0.35, 0.55, 0.45, 0.3, mulC(COL.stoneD, 1.05), { sq: 0.8, d: 0 });
      S.rock(0.3, -0.5, -0.4, 0.45, mulC(COL.moss, 0.9), { sq: 0.7, d: 0 });
    }, 6, { shadow: true, rad: 0.9, name: 'trap.boulder' }),
    pebble: new PartBatch((S) => { S.rock(0.22, 0, 0, 0, COL.stone, { d: 0 }); }, 120, { shadow: false, rad: 0.2, name: 'trap.pebble' }),
  };
}

/**
 * Spike rows must not sit under cover props (encounter cover is placed after the trap slots are chosen): slide a whole
 * row (plates at the same road position) along the road to the nearest spot where every plate and a walking margin
 * round it are free of obstacles. Logged in G.trapMoves.
 */
function clearSpikeRows(W) {
  const rows = [];
  for (const s of W.trapSlots) {
    if (s.kind !== 'spikes') continue;
    const row = rows.find((r) => Math.abs(W.sAt(s.x, s.z) - r.s) < 1.5); if (row) row.list.push(s); else rows.push({ s: W.sAt(s.x, s.z), list: [s] });
  }
  G.trapMoves = [];
  const free = (list, ds) => list.every((s) => { const p = W.roadAt(W.sAt(s.x, s.z) + ds), x = s.x + (p.x - W.roadAt(W.sAt(s.x, s.z)).x), z = s.z + (p.z - W.roadAt(W.sAt(s.x, s.z)).z); return !W.insideObstacle(x, z, 1.45 + 0.8, null, 'move') && W.excess(x, z) < -1.1; });
  for (const r of rows) {
    if (free(r.list, 0)) continue;
    let best = null;
    for (let k = 1; k <= 20 && best === null; k++) for (const sg of [-1, 1]) if (best === null && free(r.list, sg * k * 0.5)) best = sg * k * 0.5;
    if (best === null) { G.trapMoves.push({ s: +r.s.toFixed(1), moved: false }); continue; }
    for (const s of r.list) {
      const p0 = W.roadAt(W.sAt(s.x, s.z)), p1 = W.roadAt(W.sAt(s.x, s.z) + best);
      s.x += p1.x - p0.x; s.z += p1.z - p0.z; s.y = W.heightAt(s.x, s.z); s.rot = Math.atan2(p1.tx, p1.tz);
    }
    G.trapMoves.push({ s: +r.s.toFixed(1), by: best });
  }
}

/** The log's swing zone must hold no prop and no encounter cover nearby (hiding from archers inside the zone would be a trap
 * the player cannot read): slide the frame along the road to the nearest clear spot. Logged in G.trapMoves. */
function clearLog(W) {
  const cover = new Set(W.encounters.flatMap((e) => e.cover));
  for (const s of W.trapSlots) {
    if (s.kind !== 'log') continue;
    const s0 = W.sAt(s.x, s.z);
    const ok = (ds) => {
      const p = W.roadAt(s0 + ds), nx = -p.tz, nz = p.tx;
      for (const o of W.obstaclesNear(p.x, p.z, 9)) {
        if (!o.move || o.kind === 'water' || o.kind === 'rail') continue;
        const dx = o.x - p.x, dz = o.z - p.z, al = Math.abs(dx * p.tx + dz * p.tz), lt = Math.abs(dx * nx + dz * nz), R = o.R || o.r || 1;
        if (al < 3.6 + R && lt < 4.2 + R) return false;
        if (cover.has(o.id) && Math.hypot(dx, dz) < 6.5) return false;
      }
      return W.excess(p.x, p.z) < -3.9;
    };
    let best = null;
    for (let k = 0; k <= 24 && best === null; k++) for (const sg of k ? [-1, 1] : [1]) if (best === null && ok(sg * k * 0.5)) best = sg * k * 0.5;
    if (best === null || best === 0) { if (best === null) G.trapMoves.push({ log: true, moved: false }); continue; }
    const p = W.roadAt(s0 + best); s.x = p.x; s.z = p.z; s.y = W.heightAt(p.x, p.z); s.axisX = p.tx; s.axisZ = p.tz;
    G.trapMoves.push({ log: true, by: best });
  }
}

export function initTraps(world) {
  if (!B) buildBatches();
  const W = world;
  // level 2 (per map): the layout puts traps between tight verges on purpose (they cannot be walked round), so the
  // level-1 rule that slides spike rows and the log frame to open ground is off there (world.trapsFixed overrides)
  const fixed = W.trapsFixed !== undefined ? !!W.trapsFixed : G.level === 2;
  if (fixed) G.trapMoves = []; else { clearSpikeRows(W); clearLog(W); }
  G.traps = world.trapSlots.map((s, i) => {
    const t = { id: i, slot: s, kind: s.kind, t: 0, state: 'idle', act: 0, hitAct: -1, dodgeAct: -1, grace: 0, shift: 0 };
    if (s.kind === 'fire') {
      t.light = addLightSource({ x: s.x + s.dirX * 2, y: s.y + 0.3, z: s.z + s.dirZ * 2, color: 0xff7a30, intensity: 0, range: 9, flicker: 1 });
      // the housing is solid (blocks walking and shots); it sits against the verge wall
      W.addObstacle({ type: 'circle', x: s.x - s.dirX * 0.1, z: s.z - s.dirZ * 0.1, r: 0.55, y0: s.y - 1.6, y1: s.y + 0.75, kind: 'trapVent' });
    } else if (s.kind === 'log') {
      t.nx = -s.axisZ; t.nz = s.axisX; t.Lr = s.height - 1.25; t.theta = 0; t.omega = 0;
      for (const sd of [-1, 1]) W.addObstacle({ type: 'circle', x: s.x + t.nx * sd * 3.5, z: s.z + t.nz * sd * 3.5, r: 0.32, y0: s.y - 1, y1: s.y + 4.6, kind: 'trapPost' });
    } else if (s.kind === 'boulders') {
      const cum = [0]; for (let k = 1; k < s.path.length; k++) cum.push(cum[k - 1] + Math.hypot(s.path[k][0] - s.path[k - 1][0], s.path[k][2] - s.path[k - 1][2]));
      t.cum = cum; t.total = cum[cum.length - 1]; t.list = []; t.timer = s.every - 0.5; t.warned = false; t.landed = false;
    }
    return t;
  });
  return G.traps;
}

// ============================================================================================ shared rules
/** Hero inside an active hazard: dodge (roll i-frames), grace, or hit once per activation. → true when damage landed. */
function heroHazard(t, dmg, o = {}) {
  const h = G.hero; if (!h || h.dead || G.phase !== 'play') return false;
  if (t.hitAct === t.act) return false;
  if (h.state === 'roll') {            // the whole roll dodges a trap, startup and tail included (rolling THROUGH is safe)
    if (t.dodgeAct !== t.act) { t.dodgeAct = t.act; G.stats.trapBlockedByRoll++; bus.emit('trapDodge', { kind: t.kind, x: h.x, z: h.z }); }
    t.grace = GRACE; return false;
  }
  if (t.grace > 0) return false;
  const ok = damageHero(dmg, Object.assign({ source: 'trap', trap: t.kind }, o));
  if (ok) { t.hitAct = t.act; G.stats.trapHits = (G.stats.trapHits || 0) + 1; }
  return ok;
}
function near(x, z, r) { const h = G.hero; return h && dist2(h.x, h.z, x, z) < r * r; }
function trapSfx(name, x, z, o) { if (near(x, z, SOUND_R)) sfx(name, x, z, o); }
function setState(t, s, x, z) {
  if (t.state === s) return;
  t.state = s;
  if (s === 'warn' || s === 'active') bus.emit('trap', { kind: t.kind, x, z, phase: s, id: t.id });
  if (s === 'active') t.act++;
}
/** Hero burn from a fire jet: small damage over time that never kills and never stuns. */
function heroBurn(dt) {
  const h = G.hero; if (!h || !h.burnT) return;
  h.burnT = Math.max(0, h.burnT - dt); h.burnAcc = (h.burnAcc || 0) + 4 * dt;
  if (h.burnAcc >= 1) { h.burnAcc -= 1; if (h.hp > 1) h.hp -= 1; }
  if (Math.random() < 0.3) fxGlow(h.x + (Math.random() - 0.5) * 0.5, h.y + 0.5 + Math.random(), h.z + (Math.random() - 0.5) * 0.5, 0.25, [1.8, 0.6, 0.2], 0.3, { vy: 1.2 });
}
/** Phase of a periodic trap: u in [0, period). `shift` lets a reel align a trap's cycle to a known time. */
const cyc = (t, period, phase) => (((G.time + phase + t.shift) % period) + period) % period;

// ============================================================================================ update
export function updateTraps(dt) {
  const h = G.hero;
  for (const t of G.traps) {
    t.t += dt;
    if (h && h.state !== 'roll') t.grace = Math.max(0, t.grace - dt);
    if (t.kind === 'spikes') updateSpikes(t, dt);
    else if (t.kind === 'fire') updateVent(t, dt);
    else if (t.kind === 'log') updateLog(t, dt);
    else if (t.kind === 'boulders') updateBoulders(t, dt);
  }
  heroBurn(dt);
}

// ---- spikes: idle → rattle 0.6 s (holes glow, plate shakes) → up 0.8 s (12 damage) → retract
function updateSpikes(t, dt) {
  const s = t.slot, u = cyc(t, s.period, s.phase); t.u = u;
  const prev = t.state;
  if (u < s.rattle) setState(t, 'warn', s.x, s.z); else if (u < s.rattle + s.up) setState(t, 'active', s.x, s.z); else setState(t, 'idle', s.x, s.z);
  if (prev !== t.state) { if (t.state === 'warn') trapSfx('spikeRattle', s.x, s.z); else if (t.state === 'active') { trapSfx('spikeUp', s.x, s.z); fxDust(s.x, s.y, s.z, 4, { size: 0.3, speed: 2 }); } }
  // level 2 (round 2): the last 0.5 s before the spikes fire is its own state on the plate (red rim) with a short
  // rising hiss, so the three looks (dark grate, red rim, bright spikes) never sit close together
  const pre = G.level === 2 && t.state === 'warn' && u >= s.rattle - SPIKE_PRE;
  if (pre && !t.pre && G.time - preSfxT > 0.2) { preSfxT = G.time; trapSfx('ventHiss', s.x, s.z, { pitch: 1.4, gain: 0.45 }); }   // one per row
  t.pre = pre;
  // spike height 0..1: peek while rattling, snap up in 0.06 s, hold, drop in the last 0.15 s
  const ua = u - s.rattle;
  t.k = t.state === 'warn' ? 0.06 + 0.04 * Math.abs(Math.sin(u * 60)) : t.state === 'active' ? Math.min(1, ua / 0.06) * (ua > s.up - 0.15 ? sat((s.up - ua) / 0.15) : 1) : 0;
  if (t.state !== 'active' || t.k < 0.35) return;
  const h = G.hero; if (!h || h.dead) return;
  const c = Math.cos(s.rot), sn = Math.sin(s.rot), dx = h.x - s.x, dz = h.z - s.z;
  const lx = dx * c - dz * sn, lz = dx * sn + dz * c, m = h.r * 0.6;
  if (Math.abs(lx) < s.w / 2 + m && Math.abs(lz) < s.d / 2 + m && Math.abs(h.y - s.y) < 1) heroHazard(t, s.damage, { knock: 2, dirX: 0, dirZ: 0 });
}

// ---- fire vent: idle → hiss + glowing mouth 0.7 s → jet across the road 1.2 s (15 damage + short burn)
const VENT_WARN = 0.7, LOG_LEAD = 0.4;
function updateVent(t, dt) {
  const s = t.slot, u = cyc(t, s.every, s.phase), prev = t.state; t.u = u;
  if (u < s.burn) setState(t, 'active', s.x, s.z); else if (u >= s.every - VENT_WARN) setState(t, 'warn', s.x, s.z); else setState(t, 'idle', s.x, s.z);
  if (prev !== t.state) { if (t.state === 'warn') trapSfx('ventHiss', s.x, s.z); else if (t.state === 'active') { trapSfx('fireRoar', s.x, s.z); } }
  t.len = t.state === 'active' ? s.length * Math.min(1, u / 0.14) * (u > s.burn - 0.12 ? 0.6 + 0.4 * sat((s.burn - u) / 0.12) : 1) : 0;
  t.warnK = t.state === 'warn' ? sat((u - (s.every - VENT_WARN)) / VENT_WARN) : 0;
  if (t.light) t.light.intensity = t.state === 'active' ? 9 : t.warnK * 2.5;
  if (t.state !== 'active' || t.len < 0.5) return;
  const h = G.hero; if (!h || h.dead) return;
  // distance from the hero to the jet segment, at jet height (the jet is low: a roll still needs its i-frames)
  const dx = h.x - s.x, dz = h.z - s.z, along = clamp(dx * s.dirX + dz * s.dirZ, 0, t.len), px = s.x + s.dirX * along, pz = s.z + s.dirZ * along;
  if (dist2(h.x, h.z, px, pz) < (0.55 + h.r) ** 2 && s.y > h.y - 0.3 && s.y < h.y + HERO_TOP) {
    if (heroHazard(t, s.damage, { knock: 3, dirX: s.dirX, dirZ: s.dirZ, element: 'fire' })) { h.burnT = 1.0; fxSparks(h.x, h.y + 1, h.z, 8, [2, 0.8, 0.3], { speed: 3 }); }
  }
}

// ---- swinging log: pendulum along the road, period 2.4 s; knock-back + 10; a rolling hero passes under it
function updateLog(t, dt) {
  const s = t.slot, w = TAU / s.period, ph = (G.time + t.shift) * w;
  const th = s.amp * Math.sin(ph), om = s.amp * w * Math.cos(ph);
  if (Math.sign(om) !== Math.sign(t.omega || 0) && t.omega) trapSfx('logCreak', s.x, s.z);                 // creak at each end
  if (Math.sign(th) !== Math.sign(t.theta || 0)) { t.act++; trapSfx('logWhoosh', s.x, s.z, { gain: 0.8 }); }   // a new pass through the bottom
  t.theta = th; t.omega = om; t.state = Math.abs(th) < 0.75 ? 'active' : 'warn';
  // timing cue (round 2, G-b): seconds to the next pass through the bottom; a tick and a lit pulse on the frame lead it
  const toPass = (PI - (((ph % PI) + PI) % PI)) / w; t.toPass = toPass;
  if (toPass < LOG_LEAD && t.lastToPass >= LOG_LEAD) trapSfx('logTick', s.x, s.z);
  t.lastToPass = toPass;
  const h = G.hero; if (!h || h.dead) return;
  const dx = h.x - s.x, dz = h.z - s.z, along = dx * s.axisX + dz * s.axisZ, lat = dx * t.nx + dz * t.nz;
  const ax = t.Lr * Math.sin(th), yc = s.y + s.height - t.Lr * Math.cos(th);
  const top = h.y + (h.state === 'roll' ? HERO_TOP_ROLL : HERO_TOP);
  if (Math.abs(lat) < 2.6 + h.r && Math.abs(along - ax) < 0.32 + h.r && yc - 0.32 < top && yc + 0.32 > h.y) {
    const dir = Math.sign(om) || 1;
    if (heroHazard(t, s.damage, { knock: s.knock, dirX: s.axisX * dir, dirZ: s.axisZ * dir })) { addTrauma(0.4); fxSparks(h.x, h.y + 1.2, h.z, 8, [1.4, 1.1, 0.7], { speed: 3 }); trapSfx('logHit', h.x, h.z); }
  }
}

// ---- boulders: every 4 s, shadow + rumble 1 s first, drop at the top, roll down the switchbacks; 20 damage; crush monsters
function pathAt(t, s, out) {
  const P = t.slot.path, C = t.cum; let k = 1; while (k < C.length - 1 && C[k] < s) k++;
  const f = clamp((s - C[k - 1]) / Math.max(1e-6, C[k] - C[k - 1]), 0, 1);
  out.x = lerp(P[k - 1][0], P[k][0], f); out.z = lerp(P[k - 1][2], P[k][2], f);
  const l = Math.hypot(P[k][0] - P[k - 1][0], P[k][2] - P[k - 1][2]) || 1; out.dx = (P[k][0] - P[k - 1][0]) / l; out.dz = (P[k][2] - P[k - 1][2]) / l;
  return out;
}
const _pa = {};
function updateBoulders(t, dt) {
  const s = t.slot, W = G.world, top = s.path[0];
  t.timer += dt;
  const toRelease = s.every - t.timer;
  t.warnK = toRelease <= s.warn ? sat(1 - toRelease / s.warn) : 0;
  if (!t.warned && toRelease <= s.warn) { t.warned = true; t.state = 'warn'; bus.emit('trap', { kind: 'boulders', x: top[0], z: top[2], phase: 'warn', id: t.id }); trapSfx('boulderRumble', top[0], top[2]); }
  if (t.timer >= s.every) {
    t.timer -= s.every; t.warned = false; t.state = 'active';
    const b = { s: 0, v: 2.5, q: new THREE.Quaternion(), hitSet: new Set(), act: 1, hitAct: -1, dodgeAct: -1, grace: 0, kind: 'boulders', drop: 0.3, y: 0, x: top[0], z: top[2], rollAcc: 0 };
    t.list.push(b);
    bus.emit('trap', { kind: 'boulders', x: top[0], z: top[2], phase: 'active', id: t.id });
  }
  const h = G.hero;
  for (let i = t.list.length - 1; i >= 0; i--) {
    const b = t.list[i];
    if (h && h.state !== 'roll') b.grace = Math.max(0, b.grace - dt);
    if (b.drop > 0) {                                    // falls in from the cliff above the top of the road
      b.drop -= dt; const gy = W.heightAt(b.x, b.z) + s.radius; b.y = gy + 7 * Math.max(0, b.drop / 0.3) ** 2;
      if (b.drop <= 0) { b.y = gy; fxDust(b.x, gy - s.radius, b.z, 12, { size: 0.5, speed: 3 }); trapSfx('boulderLand', b.x, b.z); if (near(b.x, b.z, 14)) addTrauma(0.3); }
      continue;
    }
    b.v = Math.min(s.speed, b.v + 5 * dt);
    const ox = b.x, oz = b.z; b.s += b.v * dt;
    if (b.s >= t.total) { if (!splashBoulder(b, s)) breakBoulder(b, s); t.list.splice(i, 1); continue; }
    pathAt(t, b.s, _pa); b.x = _pa.x; b.z = _pa.z; b.dx = _pa.dx; b.dz = _pa.dz; b.y = W.heightAt(b.x, b.z) + s.radius;
    // walls are the only thing that stops a boulder
    let wall = false; for (const o of W.obstaclesNear(b.x, b.z, s.radius + 1)) { if (!/wall/i.test(o.kind || '')) continue; if (W.insideObstacle(b.x, b.z, s.radius * 0.8, b.y, 'move') === o) { wall = true; break; } }
    if (wall) { breakBoulder(b, s); t.list.splice(i, 1); continue; }
    // rolling: rotate about the axis perpendicular to travel, by distance / radius
    const dl = Math.hypot(b.x - ox, b.z - oz); _ax.set(b.dz, 0, -b.dx).normalize(); _q.setFromAxisAngle(_ax, dl / s.radius); b.q.premultiply(_q);
    b.rollAcc += dl; if (b.rollAcc > 2.2) { b.rollAcc = 0; trapSfx('boulderRoll', b.x, b.z, { detail: true }); fxDust(b.x, b.y - s.radius, b.z, 3, { size: 0.35, speed: 1.4 }); if (near(b.x, b.z, 7)) addTrauma(0.06); }
    // crush monsters
    for (const m of G.monsters) {
      if (m.dead || b.hitSet.has(m) || m.fly) continue;
      const rr = s.radius + (m.r || 0.5); if (dist2(m.x, m.z, b.x, b.z) > rr * rr) continue;
      b.hitSet.add(m); damageMonster(m, s.damage, { from: b, knock: 7, dirX: b.dx, dirZ: b.dz, kind: 'boulder' }); trapSfx('boulderCrush', m.x, m.z);
    }
    // hero
    if (h && !h.dead) {
      const rr = s.radius + h.r;
      if (dist2(h.x, h.z, b.x, b.z) < rr * rr && h.y < b.y + s.radius && h.y + HERO_TOP > b.y - s.radius) {
        if (heroHazard(b, s.damage, { knock: 8, dirX: b.dx, dirZ: b.dz })) { addTrauma(0.5); trapSfx('boulderCrush', h.x, h.z); }
      }
    }
  }
  if (!t.list.length && !t.warned) t.state = 'idle';
}
/** Level 2 (round 3): a boulder that reaches the end of its chute drops into the pond at the layout's splash point
 * (W.splashes, matched by chute, else the nearest within 6 u): foam ring, droplets, mist, a deep plunge. → true when it splashed. */
function splashBoulder(b, s) {
  const W = G.world; if (G.level !== 2 || !W.splashes || !W.splashes.length) return false;
  let sp = W.splashes.find((q) => q.chute !== undefined && q.chute === s.chute && q.chute >= 0);
  if (!sp) { let bd = 36; for (const q of W.splashes) { const d = dist2(q.x, q.z, b.x, b.z); if (d < bd) { bd = d; sp = q; } } }
  if (!sp) return false;
  const y = sp.y !== undefined ? sp.y : W.heightAt(sp.x, sp.z);
  fxRing(sp.x, y, sp.z, 0.3, 2.4, 0.7, [0.85, 1.05, 1.15], { width: 0.16, a: 0.9 });
  fxRing(sp.x, y, sp.z, 0.2, 1.4, 0.45, [1.2, 1.3, 1.35], { width: 0.1, a: 0.8 });
  fxSparks(sp.x, y + 0.2, sp.z, 16, [0.85, 1.0, 1.1], { speed: 5 });
  fxDust(sp.x, y + 0.1, sp.z, 6, { col: [0.75, 0.82, 0.88], size: 0.6, speed: 1.5, a: 0.45 });
  trapSfx('boulderImpact', sp.x, sp.z, { pitch: 0.65, gain: 0.7 }); trapSfx('windHit', sp.x, sp.z, { pitch: 0.55, gain: 0.6 });
  if (near(sp.x, sp.z, 12)) addTrauma(0.15);
  return true;
}
function breakBoulder(b, s) {
  fxDust(b.x, b.y - s.radius, b.z, 16, { size: 0.55, speed: 3.5 }); fxSparks(b.x, b.y, b.z, 6, [1.2, 1.1, 0.9], { speed: 4 });
  for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; _m.compose(_p.set(b.x + Math.cos(a) * 0.4, b.y, b.z + Math.sin(a) * 0.4), b.q, _s.set(1, 1, 1)); addDebris(B.pebble, _m, null, Math.cos(a) * 3 + (b.dx || 0) * 3, 3 + Math.random() * 2, Math.sin(a) * 3 + (b.dz || 0) * 3, 6, 2.5, { rad: 0.2, bounce: 0.25 }); }
  trapSfx('boulderBreak', b.x, b.z); if (near(b.x, b.z, 12)) addTrauma(0.35);
}

// ============================================================================================ draw (per rendered frame)
export function drawTraps() {
  if (!B) return;
  const h = G.hero; if (!h) return;
  const dt = Math.max(0, Math.min(0.1, G.time - lastDrawT)); lastDrawT = G.time;
  for (const t of G.traps) {
    const s = t.slot;
    if (t.kind !== 'boulders' && !near(s.x, s.z, DRAW_R)) continue;
    if (t.kind === 'spikes') drawSpikes(t, s, dt);
    else if (t.kind === 'fire') drawVent(t, s, dt);
    else if (t.kind === 'log') drawLog(t, s);
    else if (t.kind === 'boulders') drawBoulders(t, s, dt);
  }
}
const WARM = [2.6, 1.0, 0.35], COLD = [0.25, 0.14, 0.1], SPIKE_PRE = 0.5;
function drawSpikes(t, s, dt) {
  if (G.level === 2) { drawSpikesL2(t, s); return; }
  const shake = t.state === 'warn' ? Math.sin(G.time * 90) * 0.012 : 0;
  const M0 = xf(MS[33], null, s.x + shake, s.y, s.z, 0, s.rot, 0);
  B.plate.put(M0, 0, null);
  const glow = t.state === 'warn' ? 0.6 + 0.4 * Math.sin(G.time * 40) : t.state === 'active' ? 0.5 : 0;
  B.holes.put(M0, 0, glow ? WARM.map((v, i) => lerp(COLD[i], v, glow)) : COLD);
  if (t.k > 0) B.spikes.put(xf(MS[34], M0, 0, -0.62 + 0.62 * t.k + 0.02, 0, 0, 0, 0), 0, null);
  if (t.state === 'warn' && Math.random() < 0.6) {
    const i = Math.floor(Math.random() * 4), k = Math.floor(Math.random() * 4), lx = (i - 1.5) * 0.45, lz = (k - 1.5) * 0.45, c = Math.cos(s.rot), sn = Math.sin(s.rot);
    fxGlow(s.x + lx * c + lz * sn, s.y + 0.18, s.z - lx * sn + lz * c, 0.32, [1.8, 0.7, 0.25], 0.18, { vy: 0.6 });
  }
}
/** Level 2 spike plate: dark grate (idle and early rattle) → pulsing red rim + red glow in the holes for the last
 * 0.5 s → bright spikes with a white flash as they fire. */
function drawSpikesL2(t, s) {
  const pre = t.state === 'warn' && t.u >= s.rattle - SPIKE_PRE, pk = pre ? sat((t.u - (s.rattle - SPIKE_PRE)) / SPIKE_PRE) : 0;
  const shake = pre ? Math.sin(G.time * 90) * 0.014 : 0;
  const M0 = xf(MS[33], null, s.x + shake, s.y, s.z, 0, s.rot, 0);
  B.plate.put(M0, 0, null);
  const pulse = 0.5 + 0.5 * Math.sin(G.time * 28);
  B.holes.put(M0, 0, pre ? [lerp(0.6, 2.6, pk * (0.6 + 0.4 * pulse)), 0.12, 0.06] : t.state === 'active' ? [0.5, 0.3, 0.2] : [0.05, 0.035, 0.03]);
  const ua = t.u - s.rattle, fire = t.state === 'active' ? 1 - sat(ua / 0.12) : 0;
  if (t.k > 0) B.spikes.put(xf(MS[34], M0, 0, -0.62 + 0.62 * t.k + 0.02, 0, 0, 0, 0), t.state === 'active' ? 0.25 + 0.6 * fire : 0, t.state === 'active' ? [1.35, 1.32, 1.3] : null);
  const gy = s.y + 0.16, ux = Math.sin(s.rot), uz = Math.cos(s.rot);
  // round 3: an engraved, dim red groove just inside the plate edge (no bright box), a warm wash over the grate
  if (pre) markRect(s.x, gy, s.z, ux, uz, s.d / 2 - 0.06, s.w / 2 - 0.06, [1.1, 0.12, 0.06], 0.3 + 0.25 * pulse * pk, { fill: 0.1 + 0.15 * pk, edge: 1, w: 0.05 });
  else if (fire > 0) markRect(s.x, gy, s.z, ux, uz, s.d / 2, s.w / 2, [2.4, 2.2, 1.8], fire * 0.8, { fill: 0.5 * fire, edge: 0, w: 0 });
  if (pre && Math.random() < 0.5) fxGlow(s.x, s.y + 0.2, s.z, 0.5 + 0.6 * pk, [2.2, 0.3, 0.12], 0.08);
  if (fire > 0.9) fxGlow(s.x, s.y + 0.5, s.z, 1.4, [2.4, 2.2, 1.8], 0.1);
}
function drawVent(t, s, dt) {
  const yaw = Math.atan2(s.dirX, s.dirZ), base = s.y - 0.6;
  const M0 = xf(MS[33], null, s.x, base, s.z, 0, yaw, 0);
  B.vent.put(M0, 0, null);
  const k = t.state === 'active' ? 1 : t.warnK;
  B.mouth.put(xf(MS[34], M0, 0, 0.6, 0.53, 0, 0, 0), 0, k > 0 ? [lerp(0.3, 3, k), lerp(0.15, 1.2, k), lerp(0.1, 0.4, k)] : G.level === 2 ? [0.04, 0.03, 0.03] : [0.2, 0.12, 0.1]);
  const mx = s.x + s.dirX * 0.6, mz = s.z + s.dirZ * 0.6;
  // the jet's lane on the road, three looks that never read alike (round 2, G-a):
  //   idle  a thin dark-red outline only;
  //   warn  an orange outline and a dim dithered fill (2-texel blocks) that pulses and grows out from the nozzle over
  //         the wind-up, so its length says how soon the jet comes;
  //   live  solid red-orange with dark edges, brightest at the nozzle (falloff), flame tongues flickering along it.
  const wk = t.warnK || 0;
  if (G.level === 2) {
    // round 3 (L2): idle shows nothing on the floor; while charging, a soft warm tint fills the strip from the nozzle
    // (its reach says how soon the jet comes); live as before
    // round 4: a floor grate of short slits across the jet's whole span (wall face to wall face, s.length from the
    // layout); dark when idle, all slits brightening together while it charges, embers and a heat haze rising
    if (t.state !== 'active') {
      const n = Math.max(3, Math.round(s.length / 0.42)), px = -s.dirZ, pz = s.dirX, warm = t.state === 'warn' ? wk : 0;
      for (let i = 0; i < n; i++) {
        const d = (i + 0.5) / n * s.length, cx = mx + s.dirX * d, cz = mz + s.dirZ * d, fl = 0.85 + 0.15 * Math.sin(G.time * 17 + i * 1.7);
        const col = warm > 0 ? [lerp(0.25, 2.2, warm * fl), lerp(0.06, 0.6, warm * fl), lerp(0.03, 0.12, warm)] : [0.02, 0.015, 0.012];
        markRect(cx, G.world.heightAt(cx, cz) + 0.01, cz, px, pz, 0.5, 0.055, col, warm > 0 ? 0.55 + 0.4 * warm : 0.55, { fill: 1, edge: 0, w: 0 });
      }
      if (warm > 0.25 && Math.random() < 0.5 * warm) { const d = Math.random() * s.length, cx = mx + s.dirX * d, cz = mz + s.dirZ * d; fxSparks(cx, G.world.heightAt(cx, cz) + 0.05, cz, 1, [2.2, 0.8, 0.25], { speed: 0.8, size: 0.05 }); }
      if (warm > 0.4 && Math.random() < 0.3) { const d = Math.random() * s.length; fxGlow(mx + s.dirX * d, s.y - 0.3, mz + s.dirZ * d, 0.8, [0.35 * warm, 0.12 * warm, 0.04 * warm], 0.3, { vy: 0.5 }); }
    }
  } else if (t.state === 'idle') laneEdges(mx, mz, s.dirX, s.dirZ, s.length, 0.75, [0.7, 0.16, 0.08], 0.45, 0.05);
  else if (t.state === 'warn') {
    const pulse = 0.5 + 0.5 * Math.sin(G.time * 14), reach = 0.25 + 0.75 * sat(wk * 1.25);
    // amber-orange (not the log footprint's or the HUD's yellow-gold), outline + dither
    laneFill(mx, mz, s.dirX, s.dirZ, s.length, 0.72, (f) => (f > reach ? 0 : (0.2 + 0.32 * wk + 0.1 * pulse) * (1 - 0.4 * f)), [1.2, 0.17, 0.02], 0.95, true);
    laneEdges(mx, mz, s.dirX, s.dirZ, s.length, 0.75, [1.3, 0.22, 0.03], 0.75 + 0.25 * wk, 0.08);
  }
  if (t.state === 'active') {
    laneFill(mx, mz, s.dirX, s.dirZ, s.length, 0.72, (f) => (f * s.length > (t.len || 0) + 0.3 ? 0 : 0.85 - 0.3 * f), [1.15, 0.2, 0.05], 1, false);
    laneEdges(mx, mz, s.dirX, s.dirZ, s.length, 0.78, [0.09, 0.02, 0.015], 0.9, 0.12);
    const px = -s.dirZ, pz = s.dirX, L0 = Math.max(0.5, t.len || 0);
    for (let i = 0; i < 6; i++) {                                         // flame tongues, re-rolled a few times a second
      const r1 = hash(i * 7.1 + Math.floor(G.time * 9)), r2 = hash(i * 3.7 + 11 + Math.floor(G.time * 9));
      const d = 0.4 + r1 * (L0 - 0.6), j = (r2 - 0.5) * 0.9, fx = mx + s.dirX * d + px * j, fz = mz + s.dirZ * d + pz * j;
      markFlame(fx, G.world.heightAt(fx, fz) + 0.01, fz, s.dirX, s.dirZ, 0.32 + 0.22 * r2, 0.2 + 0.08 * r1, [2.2, 0.7, 0.16], 0.95);
    }
  }
  if (t.state === 'warn') {
    fxGlow(mx, s.y, mz, 0.25 + 0.75 * wk, [1.8, 0.6, 0.2], 0.04);                                  // the nozzle glow grows
    if (Math.random() < 0.6 * wk) fxSparks(mx, s.y, mz, 1 + Math.floor(3 * wk), [2, 0.9, 0.3], { speed: 1.5 + 2.5 * wk, dx: s.dirX, dz: s.dirZ, size: 0.07 });
    if (Math.random() < 0.5) fxGlow(mx, s.y, mz, 0.3 + 0.5 * t.warnK, [1.8, 0.6, 0.2], 0.15);
    if (Math.random() < 0.25) fxDust(mx, s.y - 0.1, mz, 1, { col: [0.3, 0.27, 0.25], size: 0.25, a: 0.45, vx: s.dirX * 1.5, vz: s.dirZ * 1.5 });
  } else if (t.state === 'active' && t.len > 0.1) {
    const n = 9, px = -s.dirZ, pz = s.dirX;
    for (let i = 0; i < n; i++) {
      const f = Math.random() ** 0.8, d = 0.5 + f * (t.len - 0.5), j = (Math.random() - 0.5) * (0.2 + 0.6 * f);
      const sz = 0.45 + 0.6 * f, c = f < 0.3 ? [2.6, 1.6, 0.7] : f < 0.75 ? [2.4, 0.9, 0.28] : [1.6, 0.45, 0.15];
      fxGlow(mx + s.dirX * d + px * j, s.y + (Math.random() - 0.4) * 0.3 * (0.5 + f), mz + s.dirZ * d + pz * j, sz, c, 0.12 + 0.1 * Math.random(), { vx: s.dirX * 6, vz: s.dirZ * 6, vy: 0.6 + f, size1: sz * 1.4 });
    }
    if (Math.random() < 0.3) { const d = t.len * (0.6 + 0.4 * Math.random()); fxDust(mx + s.dirX * d, s.y + 0.3, mz + s.dirZ * d, 1, { col: [0.22, 0.2, 0.2], size: 0.5, a: 0.4, vx: s.dirX * 2, vz: s.dirZ * 2 }); }
  }
}
function drawLog(t, s) {
  const yaw = Math.atan2(t.nx, t.nz) - HPI;                // local x = across the road (n), local z = along the axis
  const M0 = xf(MS[33], null, s.x, s.y, s.z, 0, yaw, 0);
  // lit pulse on the frame over the 0.4 s before each pass (and the beam lamps flare): "it comes through now"
  const lead = t.toPass !== undefined ? sat(1 - t.toPass / LOG_LEAD) : 0, pulse = lead * lead;
  B.frame.put(M0, 0.22 * pulse, pulse > 0.02 ? [1 + 1.1 * pulse, 1 + 0.35 * pulse, 1 - 0.2 * pulse] : null);
  if (pulse > 0.05) for (const sd of [-1, 1]) fxGlow(s.x + t.nx * sd * 3.5, s.y + 4.75, s.z + t.nz * sd * 3.5, 0.35 + 0.5 * pulse, [2.4, 1.1, 0.35], 0.05);
  // pivot on the beam, swing about local x: positive theta moves the log toward +z local (= +axis)
  const Mp = xf(MS[34], M0, 0, s.height, 0, t.theta || 0, 0, 0);
  const Ml = xf(MS[35], Mp, 0, -t.Lr, 0, -(t.theta || 0) * 0.15, 0, 0); (G.level === 2 ? B.logL2 : B.log).put(Ml, 0, null);
  for (const sd of [-1, 1]) B.rope.put(xf(MS[36], Mp, sd * 2.0, -0.12, 0, 0, 0, 0, 1, t.Lr - 0.2, 1), 0, null);
  // the swept strip on the ground, flashing as the log nears the bottom of its swing (the dangerous moment), and a
  // band under the log with an arrow showing which way it is going: the timing reads in a still frame
  const th = t.theta || 0, near0 = 1 - Math.min(1, Math.abs(th) / (s.amp || 1)), reach = t.Lr * Math.sin(s.amp || 1) + 0.35;
  const flash = near0 > 0.6 ? (near0 - 0.6) / 0.4 : 0, gy = G.world.heightAt(s.x, s.z);
  if (G.level === 2) {
    // round 2 (L2): the sweep zone and its chevrons light up over the 0.4 s before each pass and dim as the log swings
    // away, so the phase reads in a still frame (dark = it is going away, bright = it comes through now)
    const away = th * (t.omega || 0) > 0, zk = Math.max(pulse, away ? 0.15 * near0 : 0.55 * near0 * near0);
    // round 3: a faint warm wash with a thin dim edge (the bright filled box read as a signboard); the chevrons carry the cue
    // round 4: no box at all: a faint dark scuff arc worn into the ground where the log skims, bowed along the swing
    for (let i = -6; i <= 6; i++) {
      const u = i / 6, lat = u * 2.3, al = (1 - u * u) * 0.35, cx = s.x + t.nx * lat, cz = s.z + t.nz * lat;
      for (const sd of [-1, 1]) { const x = cx + s.axisX * al * sd, z = cz + s.axisZ * al * sd; markRect(x, G.world.heightAt(x, z) + 0.01, z, s.axisX, s.axisZ, 0.16, 0.17, [0.03 + 0.25 * zk, 0.025 + 0.1 * zk, 0.02], 0.35, { fill: 1, edge: 0, w: 0 }); }
    }
    t.zoneK = zk;
  } else markRect(s.x, gy, s.z, s.axisX, s.axisZ, reach, 2.6, [1.7, 0.75, 0.25], 0.5 + 0.5 * flash, { fill: 0.06 + 0.22 * flash, edge: 0.55 + 0.45 * flash, w: 0.1 });
  const al = t.Lr * Math.sin(th), lx = s.x + s.axisX * al, lz = s.z + s.axisZ * al, dir = Math.sign(t.omega || 1);
  if (G.level !== 2) markRect(lx, G.world.heightAt(lx, lz), lz, s.axisX, s.axisZ, 0.32, 2.5, [1.9, 0.6, 0.2], 0.35 + 0.6 * near0, { fill: 0.5, edge: 1, w: 0.08 });   // L2: the round log's own shadow shows where it is
  for (const sd of [-1.4, 0, 1.4]) { const cx = lx + s.axisX * dir * 0.75 + t.nx * sd, cz = lz + s.axisZ * dir * 0.75 + t.nz * sd; markChevron(cx, G.world.heightAt(cx, cz), cz, s.axisX * dir, s.axisZ * dir, 0.3, [2.0, 0.8, 0.3], G.level === 2 ? 0.12 + 0.88 * (t.zoneK || 0) : 0.4 + 0.5 * near0); }
}
const hash = (v) => { const x = Math.sin(v * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** Hazard lane borders from (x, z) along (dx, dz): two side strips and the far end, in short pieces that follow the slope. */
function laneEdges(x, z, dx, dz, len, hw, col, a, bw) {
  const W = G.world, n = Math.max(1, Math.ceil(len / 1.2)), seg = len / n, px = -dz, pz = dx;
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) * seg, cx = x + dx * c, cz = z + dz * c, gy = W.heightAt(cx, cz);
    for (const sd of [-1, 1]) markRect(cx + px * sd * hw, gy, cz + pz * sd * hw, dx, dz, seg / 2 + 0.03, bw, col, a, { fill: 1, edge: 1, w: 0 });
  }
  const ex = x + dx * len, ez = z + dz * len; markRect(ex, W.heightAt(ex, ez), ez, dx, dz, bw, hw + bw, col, a, { fill: 1, edge: 1, w: 0 });
}
/** Lane fill in pieces; dens(f) gives each piece's density/alpha from its position f 0..1 along the lane (falloff). */
function laneFill(x, z, dx, dz, len, hw, dens, col, a, dither) {
  const W = G.world, n = Math.max(1, Math.ceil(len / 1.2)), seg = len / n;
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n, k = dens(f); if (k <= 0.01) continue;
    const c = (i + 0.5) * seg, cx = x + dx * c, cz = z + dz * c, gy = W.heightAt(cx, cz), cc = col.map((v) => v * (1 - 0.3 * f));
    if (dither) markDither(cx, gy, cz, dx, dz, seg / 2, hw, cc, a, { density: k });
    else markRect(cx, gy, cz, dx, dz, seg / 2 + 0.03, hw, cc, a, { fill: k, edge: k, w: 0 });
  }
}
function drawBoulders(t, s, dt) {
  const top = s.path[0], W = G.world;
  if (t.warnK > 0 && near(top[0], top[2], DRAW_R)) {
    // telegraph: a shadow that grows where the boulder will land, pebbles trickling down
    const gy = W.heightAt(top[0], top[2]), r = lerp(0.4, 1.0, t.warnK) * s.radius * 2;
    fxPart(top[0], gy + 0.05, top[2], { life: 0.05, size: r * 2, size1: r * 2, col: [0.02, 0.02, 0.05], a: 0.25 + 0.4 * t.warnK, type: 3, add: false, flat: true });
    if (Math.random() < 0.35) fxDust(top[0] + (Math.random() - 0.5) * 1.5, gy + 3 + Math.random() * 2, top[2] + (Math.random() - 0.5) * 1.5, 1, { size: 0.2, speed: 0.3, a: 0.5 });
  }
  // the lane: chevrons down the path wherever a boulder is coming (warning or rolling), brightest just ahead of each
  // boulder, plus a dark shadow running ~1.5 m ahead of it, so the hero's stretch of road warns before the rock shows
  if (t.warnK > 0 || t.list.length) {
    // round 2 (G-c): outlined chevrons in two rows across the boulder's width, lit on every stretch near the hero (the
    // hero's own leg of the switchback too, not only just ahead of the rock), brightest ahead of each boulder
    const hw = s.radius * 0.55;
    for (let d = 1.2; d < t.total; d += 1.9) {
      pathAt(t, d, _pa); if (!near(_pa.x, _pa.z, 18)) continue;
      let k = Math.max(t.warnK * sat(1 - d / 14), t.list.length ? 0.5 : 0.35 * t.warnK);
      for (const b of t.list) { if (b.drop > 0) { k = Math.max(k, sat(1 - d / 10)); continue; } const ahead = d - b.s; if (ahead > -0.5 && ahead < 16) k = Math.max(k, 0.5 + 0.5 * sat(1 - ahead / 16)); }
      if (k <= 0.02) continue;
      const blink = k > 0.85 && Math.floor(G.time * 8) % 2 ? 0.75 : 1;
      for (const sd of [-1, 1]) { const cx = _pa.x - _pa.dz * hw * sd, cz = _pa.z + _pa.dx * hw * sd; markChevron(cx, W.heightAt(cx, cz), cz, _pa.dx, _pa.dz, 0.4, [2.3, 0.62, 0.14], k * blink, true); }
    }
    for (const b of t.list) { if (b.drop > 0 || b.s + 1.5 > t.total) continue; pathAt(t, b.s + 1.5, _pa); markDisc(_pa.x, W.heightAt(_pa.x, _pa.z), _pa.z, s.radius * 1.05, [0.02, 0.02, 0.04], 0.55, { fill: 0.6, edge: 0.6, w: 0 }); }
  }
  for (const b of t.list) {
    if (!near(b.x, b.z, DRAW_R)) continue;
    _m.compose(_p.set(b.x, b.y, b.z), b.q, _s.set(s.radius, s.radius, s.radius));
    B.boulder.put(_m, 0, null);
    if (b.drop > 0) { const gy = W.heightAt(b.x, b.z); fxPart(b.x, gy + 0.05, b.z, { life: 0.05, size: s.radius * 2.2, size1: s.radius * 2.2, col: [0.02, 0.02, 0.05], a: 0.6, type: 3, add: false, flat: true }); }
  }
}
/** Reel helper: shift a periodic trap so its cycle starts (warn begins) at game time `at`. */
export function alignTrap(t, at) {
  const s = t.slot;
  if (t.kind === 'spikes') t.shift = -((at + s.phase) % s.period);
  else if (t.kind === 'fire') t.shift = -((at + s.phase) % s.every) + s.every - VENT_WARN;   // warn starts at `at`
  else if (t.kind === 'log') t.shift = -at;                                                     // theta = 0 (bottom) at `at`
  else if (t.kind === 'boulders') { t.timer = s.every - s.warn - Math.max(0, at - G.time); t.warned = false; }
}
export const trapsInfo = () => G.traps.map((t) => ({ id: t.id, kind: t.kind, state: t.state, live: t.list ? t.list.length : undefined }));
