// Projectiles: hero arrows, wind slashes and staff spells (fire, ice, whirlwind); enemy kinds are registered into PKINDS
// by the monster builder. Every projectile from either side is stopped by obstacles (world.segmentBlocked on the swept
// segment, tested at the lower and the upper height of the step) and by the terrain, with an impact effect.
// Invariant counted in G.stats.projectilesThroughObstacles: a live projectile is never inside a blocking obstacle.
// Round 2 (S1): the three spells read apart at play zoom by shape, colour and trail, not by colour alone: fire = orange
// body round a yellow core with rising embers, ice = a faceted cyan-white shard pointing along its flight with falling
// frost, whirlwind = a pale green spiral funnel; impacts: fire burst + scorch mark, ice shatter + frost ring + shards,
// wind gust (dust ring and radial streaks). Whirlwinds hit each monster they carry once per `tick` s, up to `ticks`.
//
// def: { kind, owner: 'hero' | 'enemy', x, y, z, vx, vy, vz | (dirX, dirZ, speed), dmg, r = 0.15, range = 30,
//        dropAfter = Infinity, gravity = 18, dropDrag = 0 (horizontal drag once dropping), pierce = false, knock = 3,
//        element, life = 4, color, light {color, intensity, range}, stickTime (stuck arrows), fromX/fromZ (first swept
//        segment starts there: a shot from beside a crate cannot start past it), delay (s before it appears),
//        onHit(p, target), onBlock(p, obstacle), onGround(p), onExpire(p), data }
// PKINDS[kind] = { visual: 'arrow'|'slash'|'orb'|'whirl'|'none', stick?, stickTime?, color?, update?(p, dt),
//                  impact?(p, what: 'hit'|'block'|'ground'|'expire', target), draw?(p) }
import * as THREE from 'three';
import { G, bus, swapRemove, clamp, sat, lerp, TAU } from './state.js';
import { PartBatch, xf, MS, RIGOUT } from './actors.js';
import { COL } from './look.js';
import { L, mulC } from './soup.js';
import { fxGlow, fxSparks, fxDust, fxRing, fxLight, fxPart, fxImpact, addLightSource, removeLightSource } from './fx.js';
import { sfx } from './audio.js';

let B = null;
export const COVER_Y = 1.1;            // flat shots are tested at most this high above the ground (see updateProjectiles)
let DMG = { monster: null, hero: null };
/** game.js wires the damage functions in (avoids an import cycle). */
export function setDamageHooks(monsterFn, heroFn) { DMG.monster = monsterFn; DMG.hero = heroFn; }

// ============================================================================================ impact effects
const FROST = [];                       // frost decals left by ice balls {x, y, z, rot, t, life, s}
const ICEBITS = [];                     // shard pieces of a shattered ice ball (drawn with the iceShard batch)
function impactSparks(p) { fxSparks(p.x, p.y, p.z, 5, p.color || p.def.color || [1.3, 1.1, 0.8], { speed: 3 }); }
function splashDamage(p, target) {
  if (!p.splash || !DMG.monster) return;
  const BR = G.bossRoom, side = BR && BR.sealed ? BR.inside(p.x, p.z) : null;
  for (const m of G.monsters) {
    if (m.dead || m === target) continue;
    if (side !== null && BR.inside(m.x, m.z) !== side) continue;          // a sealed gate keeps the splash on its side
    const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz);
    if (d > p.splash.r + (m.r || 0.5)) continue;
    DMG.monster(m, p.splash.dmg, { from: p, knock: 1.5, dirX: dx / (d || 1), dirZ: dz / (d || 1), element: p.element, kind: 'splash', skill: 'fire' });
  }
}
const SCORCH = [];                      // (round 2: the scorch mark is now fx.js fxImpact's flat decal; kept empty)
// Impacts use fx.js fxImpact (fixer M) for the burst, plus what only a projectile knows: splash damage, frost decal
// mesh, ice shard pieces. Scale: 1 for a spell, 0.6 against cover, 0.8 for a power-4 ring (8 impacts at once).
const impScale = (p, what) => (what === 'block' ? 0.6 : p.ring ? 0.8 : 1);
function fireImpact(p, what, target) {
  const gy = G.world.heightAt(p.x, p.z), l = Math.hypot(p.vx, p.vz) || 1;
  fxImpact('fire', p.x, p.y, p.z, impScale(p, what), { dx: p.vx / l, dz: p.vz / l, gy, light: !p.ring || !!p.lightSrc });
  splashDamage(p, what === 'hit' ? target : null);
  sfx('fireImpact', p.x, p.z);
}
function iceImpact(p, what) {
  const gy = G.world.heightAt(p.x, p.z), l = Math.hypot(p.vx, p.vz) || 1;
  fxImpact('ice', p.x, p.y, p.z, impScale(p, what), { dx: p.vx / l, dz: p.vz / l, gy, light: !p.ring || !!p.lightSrc });
  // shatter: shard pieces of the crystal itself fly out and fall
  for (let i = 0; i < (p.ring ? 3 : 6); i++) { const a = Math.random() * TAU, v = 2 + Math.random() * 2.5; ICEBITS.push({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * v, vy: 1.5 + Math.random() * 2.5, vz: Math.sin(a) * v, rx: Math.random() * 3, ry: Math.random() * 3, t: 0, life: 0.55 + Math.random() * 0.3, s: 0.6 + Math.random() * 0.5 }); }
  if (ICEBITS.length > 48) ICEBITS.splice(0, ICEBITS.length - 48);
  FROST.push({ x: p.x, y: gy, z: p.z, rot: Math.random() * TAU, t: 0, life: 2.5, s: 0.9 + Math.random() * 0.3 });
  if (FROST.length > 16) FROST.shift();
  sfx('iceImpact', p.x, p.z);
}
function windImpact(p, what) {
  if (what === 'expire' && p.travelled < 1) return;
  const gy = G.world.heightAt(p.x, p.z);
  fxImpact('wind', p.x, gy + 0.8, p.z, what === 'expire' ? 0.7 : impScale(p, what), { gy });
  if (what !== 'expire') sfx('windImpact', p.x, p.z);
}

// ============================================================================================ kinds
export const PKINDS = {
  arrow: { visual: 'arrow', stick: true, stickTime: 4 },
  orb: { visual: 'orb', color: [1.6, 0.7, 0.25] },
  slash: {
    visual: 'slash', color: [1.2, 1.3, 1.5],
    impact(p, what) { if (what === 'block') { fxSparks(p.x, p.y, p.z, 6, [1.2, 1.35, 1.6], { speed: 3 }); fxGlow(p.x, p.y, p.z, 0.9, [0.8, 0.9, 1.2], 0.12); sfx('slashBlock', p.x, p.z, { detail: true }); } },
  },
  fire: {
    visual: 'fireball', color: [2.4, 0.95, 0.22],
    // ember trail: orange-red sparks that rise and flicker out, plus a dark smoke puff now and then
    update(p) {
      if (Math.random() < 0.75) fxPart(p.x + (Math.random() - 0.5) * 0.3, p.y + (Math.random() - 0.5) * 0.25, p.z + (Math.random() - 0.5) * 0.3, { vx: (Math.random() - 0.5) * 0.6, vy: 0.9 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.6, life: 0.35 + Math.random() * 0.3, size: 0.09, size1: 0.02, col: [2.3, 0.7 + Math.random() * 0.6, 0.12], type: 1, drag: 1.5 });
      if (Math.random() < 0.12) fxDust(p.x, p.y + 0.15, p.z, 1, { col: [0.22, 0.18, 0.16], size: 0.22, a: 0.35, speed: 0.3 });
    },
    impact(p, what, target) { fireImpact(p, what, target); },
  },
  ice: {
    visual: 'shard', color: [0.7, 1.55, 2.3],
    // frost trail: white-cyan flakes that fall and hang (no glow halo, so it never reads as a fire ball)
    update(p) { if (Math.random() < 0.7) fxPart(p.x + (Math.random() - 0.5) * 0.35, p.y + (Math.random() - 0.5) * 0.2, p.z + (Math.random() - 0.5) * 0.35, { life: 0.55, size: 0.08, size1: 0.03, col: [1.5, 2.0, 2.4], type: 1, grav: 1.5, drag: 3 }); },
    impact(p, what) { iceImpact(p, what); },
  },
  wind: {
    visual: 'whirl', color: [0.85, 1.55, 0.95],
    // pierces; its first tick on a monster gives the small push-back (game.js PUSH), the later ticks only damage
    update(p) {
      if (Math.random() < 0.6) { const gy = G.world.heightAt(p.x, p.z); fxDust(p.x, gy, p.z, 1, { col: [0.72, 0.68, 0.56], size: 0.3, speed: 2.2, a: 0.4 }); }
    },
    impact(p, what) { windImpact(p, what); },
  },
};

export function initProjectiles() {
  FROST.length = 0; SCORCH.length = 0; ICEBITS.length = 0;
  B = {
    arrow: new PartBatch((S) => {
      S.box(0.05, 0.05, 0.8, 0, 0, -0.12, mulC(COL.woodL, 1.2), { l: L.wood, jit: 0 });
      S.cone(0.07, 0.16, 0, 0, 0.34, COL.steel, { n: 4, l: L.metal, r: [Math.PI / 2, 0, 0], jit: 0, emis: 0.08 });
      for (const s of [-1, 1]) S.box(0.005, 0.07, 0.14, 0, s * 0.03, -0.42, COL.white, { jit: 0, r: [0, 0, s * 0.5] });
      for (const s of [-1, 1]) S.box(0.07, 0.005, 0.14, s * 0.03, 0, -0.42, COL.red, { jit: 0, r: [0, 0, s * 0.5] });
    }, 160, { shadow: false, rad: 0.05, name: 'arrow' }),
    slash: new PartBatch((S) => {
      // crescent of wind: thick in the middle, tapered tips swept back, a bright inner edge; flies along +z
      const n = 11;
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1) * 2 - 1, a = u * 1.25, r = 0.62, th = 1 - u * u;
        const x = Math.sin(a) * r, z = Math.cos(a) * r - 0.45 - (1 - th) * 0.12;
        S.box(0.17, 0.035 + 0.05 * th, 0.06 + 0.16 * th, x, 0, z, [0.85, 0.92, 1.0], { emis: 0.35 + 0.25 * th, jit: 0, r: [0, a, 0] });
        S.box(0.15, 0.02 + 0.03 * th, 0.035, Math.sin(a) * (r + 0.07 * th), 0, Math.cos(a) * (r + 0.07 * th) - 0.45 - (1 - th) * 0.12, [1.0, 1.0, 1.0], { emis: 0.8, jit: 0, r: [0, a, 0] });
      }
    }, 48, { shadow: false, rad: 0.25, name: 'slash' }),
    orbCore: new PartBatch((S) => { S.ico(1, 0, 0, 0, [1, 1, 1], { d: 1, emis: 0.9, jit: 0, rough: 0.2 }); }, 64, { shadow: false, rad: 0.2, name: 'orbCore' }),
    whirl: new PartBatch((S) => {
      // one ring of curved blades; three rings of different size spin at different rates make the funnel
      for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; S.box(0.42, 0.06, 0.07, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, [0.85, 1.0, 0.9], { emis: 0.35, jit: 0, r: [0.25, -a + 0.9, 0] }); }
    }, 96, { shadow: false, rad: 0.3, name: 'whirl' }),
    // ice shard: a long faceted crystal (flat-shaded icosahedron stretched along +z) with two side spikes
    iceShard: new PartBatch((S) => {
      S.ico(0.2, 0, 0, 0.02, [0.85, 1.0, 1.0], { d: 0, sc: [0.85, 0.85, 2.3], emis: 0.55, jit: 0, rough: 0.1 });
      S.ico(0.1, 0, 0, 0.12, [1.0, 1.0, 1.0], { d: 0, sc: [0.8, 0.8, 2.0], emis: 0.95, jit: 0, rough: 0.1 });
      for (const sx of [-1, 1]) S.ico(0.09, sx * 0.12, 0.03, -0.14, [0.75, 0.95, 1.0], { d: 0, sc: [0.7, 0.7, 1.9], emis: 0.45, jit: 0, rough: 0.1, r: [0, sx * 0.5, 0] });
    }, 96, { shadow: false, rad: 0.3, name: 'iceShard' }),
    scorch: new PartBatch((S) => {
      S.cyl(0.55, 0.02, 0, 0.012, 0, [0.12, 0.1, 0.09], { n: 7, jit: 0, rough: 1 });
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.4; S.cyl(0.2, 0.02, Math.cos(a) * 0.5, 0.01, Math.sin(a) * 0.5, [0.16, 0.13, 0.11], { n: 5, jit: 0, rough: 1 }); }
      S.cyl(0.18, 0.025, 0, 0.02, 0, [0.9, 0.35, 0.1], { n: 6, emis: 0.6, jit: 0 });            // glowing embers in the middle
    }, 16, { shadow: false, rad: 0.3, name: 'scorch' }),
    frost: new PartBatch((S) => {
      S.cyl(0.55, 0.03, 0, 0.015, 0, [0.7, 0.88, 1.0], { n: 6, emis: 0.18, jit: 0, rough: 0.15 });
      for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + 0.3, r = 0.28 + (k % 2) * 0.12; S.cone(0.07, 0.22 + (k % 3) * 0.08, Math.cos(a) * r, 0.1, Math.sin(a) * r, [0.85, 0.95, 1.0], { n: 4, emis: 0.3, jit: 0, rough: 0.15, r: [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35] }); }
      S.cone(0.09, 0.34, 0, 0.16, 0, [0.9, 1.0, 1.0], { n: 4, emis: 0.35, jit: 0, rough: 0.15 });
    }, 16, { shadow: false, rad: 0.3, name: 'frost' }),
  };
  return B;
}

export function spawnProjectile(def) {
  const k = PKINDS[def.kind] || PKINDS.orb;
  let { vx, vy, vz } = def;
  if (vx === undefined) { const sp = def.speed || 20, l = Math.hypot(def.dirX || 0, def.dirZ || 1) || 1; vx = (def.dirX || 0) / l * sp; vz = (def.dirZ || 1) / l * sp; vy = def.vy || 0; }
  const p = Object.assign({ r: 0.15, range: 30, dropAfter: Infinity, gravity: 18, dropDrag: 0, pierce: false, knock: 3, life: 4, dmg: 10, owner: 'hero', delay: 0 }, def, {
    vx, vy: vy || 0, vz, x0: def.x, z0: def.z, travelled: 0, age: 0, dead: false, grounded: false, blocked: false, stuckT: 0, hitSet: new Set(), def: k,
    from: def.fromX !== undefined ? { x: def.fromX, z: def.fromZ } : null, maxDist: 0,
    ox: def.fromX !== undefined ? def.fromX : def.x, oz: def.fromZ !== undefined ? def.fromZ : def.z,   // origin (boss-room check)
  });
  if (p.light) p.lightSrc = addLightSource({ x: p.x, y: p.y, z: p.z, color: p.light.color || 0xffa040, intensity: p.light.intensity || 6, range: p.light.range || 6, flicker: 1 });
  G.projectiles.push(p);
  bus.emit('shot', { p });
  return p;
}

function kill(p, i) { if (p.lightSrc) { removeLightSource(p.lightSrc); p.lightSrc = null; } swapRemove(G.projectiles, i); }
function impact(p, what, target) { if (p.def.impact) p.def.impact(p, what, target); bus.emit('impact', { p, what, target }); }

export function updateProjectiles(dt) {
  const W = G.world, list = G.projectiles;
  for (let i = FROST.length - 1; i >= 0; i--) { FROST[i].t += dt; if (FROST[i].t > FROST[i].life) FROST.splice(i, 1); }
  for (let i = SCORCH.length - 1; i >= 0; i--) { SCORCH[i].t += dt; if (SCORCH[i].t > SCORCH[i].life) SCORCH.splice(i, 1); }
  for (let i = ICEBITS.length - 1; i >= 0; i--) { const b = ICEBITS[i]; b.t += dt; b.vy -= 14 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.rx += dt * 9; b.ry += dt * 7; const gy = G.world.heightAt(b.x, b.z) + 0.03; if (b.y < gy) { b.y = gy; b.vy = 0; b.vx *= 0.6; b.vz *= 0.6; } if (b.t > b.life) ICEBITS.splice(i, 1); }
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.age += dt;
    if (p.grounded || p.blocked) {                 // stuck arrows linger, then fade; harmless
      p.stuckT += dt; if (p.stuckT > (p.stickTime || p.def.stickTime || 3) + 0.6) kill(p, i); continue;
    }
    if (p.age > p.life || p.travelled > p.range) { impact(p, 'expire'); if (p.onExpire) p.onExpire(p); kill(p, i); continue; }
    let px = p.x, py = p.y, pz = p.z;
    if (p.from) { px = p.from.x; pz = p.from.z; p.from = null; }         // first segment from the shooter's body
    if (p.travelled > p.dropAfter) {                                       // arrows lose force and drop in an arc
      p.vy -= p.gravity * dt;
      if (p.dropDrag) { const k = Math.exp(-p.dropDrag * dt); p.vx *= k; p.vz *= k; }
      if (!p.dropT) p.dropT = p.travelled;
    }
    if (p.def.update) p.def.update(p, dt);
    if (p.update) p.update(p, dt);
    let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
    // obstacles (both sides): swept test at the lower and the upper height of this step. A shot in flat flight counts
    // as no higher than COVER_Y above the ground, so every prop of cover height (crates, low walls) stops it whatever
    // height the shooter fires from; only a lob well above that clears low cover.
    const flat = p.travelled <= p.dropAfter && Math.abs(p.vy) < 2.5;
    const yHi = Math.max(py, ny), yLo = flat ? Math.min(py, ny, W.heightAt(px, pz) + COVER_Y) : Math.min(py, ny);
    let hit = W.segmentBlocked(px, pz, nx, nz, p.r * 0.5, yLo);
    if (!hit && yHi - yLo > 0.02) hit = W.segmentBlocked(px, pz, nx, nz, p.r * 0.5, yHi);
    // sealed boss room (bossroom.js): nothing crosses its edge either way, also over the gates or the low garden walls
    const BR = G.bossRoom;
    if (BR && BR.sealed) {
      if (p._rs === undefined) p._rs = BR.inside(px, pz);
      if (!hit && BR.inside(nx, nz) !== p._rs) {
        let lo = 0, hi = 1; for (let k = 0; k < 7; k++) { const f = (lo + hi) / 2; if (BR.inside(px + (nx - px) * f, pz + (nz - pz) * f) === p._rs) lo = f; else hi = f; }
        hit = { o: BR.edge, f: lo, x: px + (nx - px) * lo, z: pz + (nz - pz) * lo }; G.stats.barrierBlocks = (G.stats.barrierBlocks || 0) + 1;
      }
    } else p._rs = undefined;
    if (hit && hit.o === (BR && BR.edge)) { impact(p, 'block', hit.o); impactSparks(p); kill(p, i); continue; }   // no stuck arrow hanging at an unseen edge
    if (hit) {
      if (hit.o.kind === 'bossGate') p.onGate = true;
      const l = Math.hypot(p.vx, p.vz) || 1;
      p.x = hit.x - p.vx / l * 0.06; p.z = hit.z - p.vz / l * 0.06; p.y = clamp((py + ny) / 2, hit.o.y0 + 0.05, hit.o.y1 - 0.02); p.blocked = true;
      bus.emit('block', { p, o: hit.o });
      impact(p, 'block', hit.o);
      if (p.onBlock) p.onBlock(p, hit.o);
      if (!p.def.stick) { if (!p.def.impact) impactSparks(p); kill(p, i); }
      else {
        // the cover visibly takes the shot: a chunky spark burst, a flash and wood chips on the face it hit
        const l2 = Math.hypot(p.vx, p.vz) || 1;
        sfx('arrowThunk', p.x, p.z); fxSparks(p.x, p.y, p.z, 8, [1.9, 1.55, 0.9], { speed: 3.2, size: 0.14, dx: -p.vx / l2 * 0.5, dz: -p.vz / l2 * 0.5 });
        fxGlow(p.x, p.y, p.z, 1.0, [1.8, 1.4, 0.8], 0.1); fxDust(p.x, p.y - 0.3, p.z, 2, { size: 0.2, a: 0.45, col: [0.55, 0.42, 0.3], vx: -p.vx / l2, vz: -p.vz / l2 });
        p.stuckYaw = Math.atan2(p.vx, p.vz);
      }
      continue;
    }
    // terrain: grounded projectiles do no damage
    const gy = W.heightAt(nx, nz);
    if (ny <= gy + 0.02) {
      p.x = nx; p.z = nz; p.y = gy + 0.04; p.grounded = true;
      p.travelled += Math.hypot(nx - px, nz - pz); p.landDist = Math.hypot(p.x - p.x0, p.z - p.z0);
      impact(p, 'ground');
      if (p.onGround) p.onGround(p);
      if (!p.def.stick) { if (!p.def.impact) fxDust(p.x, p.y, p.z, 4); kill(p, i); }
      else { fxDust(p.x, p.y, p.z, 2, { size: 0.18 }); sfx('arrowThunk', p.x, p.z, { gain: 0.5, detail: true }); p.stuckYaw = Math.atan2(p.vx, p.vz); p.y = gy + 0.12; }
      continue;
    }
    // out of the playable band (into cliffs, past the slab)
    if (W.excess(nx, nz) > 4) { impact(p, 'expire'); kill(p, i); continue; }
    p.travelled += Math.hypot(nx - px, nz - pz); p.x = nx; p.y = ny; p.z = nz;
    // positions for the fading trail copies of orbs (one every ~0.22 u, 6 kept)
    if (!p.hist) p.hist = [];
    const lh = p.hist[0]; if (!lh || (lh[0] - p.x) ** 2 + (lh[1] - p.y) ** 2 + (lh[2] - p.z) ** 2 > 0.05) { p.hist.unshift([p.x, p.y, p.z]); if (p.hist.length > 6) p.hist.length = 6; }
    p.maxDist = Math.max(p.maxDist, Math.hypot(p.x - p.x0, p.z - p.z0));
    // independent invariant: a live projectile must never be inside a projectile-blocking obstacle
    if (W.insideObstacle(p.x, p.z, 0, p.y, 'proj')) { G.stats.projectilesThroughObstacles++; if (G.errors.length < 50) G.errors.push(`projectile ${p.kind} inside an obstacle at ${p.x.toFixed(1)},${p.z.toFixed(1)}`); }
    // hits
    if (p.owner === 'hero') {
      for (const m of G.monsters) {
        if (m.dead) continue;
        if (p.hitSet.has(m)) {                          // whirlwind ticks: hit again while carrying the monster
          if (!p.tick) continue;
          const hc = p.hitN || (p.hitN = new Map()), n = hc.get(m) || 1; if (n >= (p.ticks || 1) || p.age - (p.hitAt.get(m) || 0) < p.tick) continue;
        }
        const rr = (m.r || 0.5) + p.r, dx = m.x - p.x, dz = m.z - p.z;
        if (dx * dx + dz * dz > rr * rr) continue;
        // hero shots and spells are aimed up at fliers (a hovering bat sits above the shot line); wind slashes are the
        // sword's and keep the height test, so a hovering bat is out of their reach too
        const my = m.y + (m.fly || 0); if (!(m.def && m.def.fly && p.kind !== 'slash') && (p.y + p.r < my - 0.3 || p.y - p.r > my + (m.h || 1) + 0.35)) continue;
        if (p.tick) { const hc = p.hitN || (p.hitN = new Map()); hc.set(m, p.hitSet.has(m) ? (hc.get(m) || 1) + 1 : 1); (p.hitAt || (p.hitAt = new Map())).set(m, p.age); }
        p.hitSet.add(m);
        const l = Math.hypot(p.vx, p.vz) || 1;
        const first = !p.tick || (p.hitN && p.hitN.get(m)) === 1;            // a whirlwind's later ticks never push again
        if (DMG.monster) DMG.monster(m, p.dmg, { from: p, knock: p.knock, dirX: p.vx / l, dirZ: p.vz / l, element: p.element, kind: p.kind, skill: p.skill, first });
        if (p.onHit) p.onHit(p, m);
        if (!p.pierce) { p.dead = true; impact(p, 'hit', m); if (p.kind === 'arrow') sfx('arrowHit', p.x, p.z); break; }
        if (p.kind === 'slash') { fxSparks(m.x, p.y, m.z, 5, [1.2, 1.35, 1.6], { speed: 3, dx: p.vx / l, dz: p.vz / l }); sfx('slashHit', m.x, m.z); }
      }
    } else if (G.hero && !G.hero.dead) {
      const h = G.hero, rr = h.r + p.r, dx = h.x - p.x, dz = h.z - p.z;
      if (!p.hitSet.has(h) && dx * dx + dz * dz < rr * rr && p.y > h.y - 0.2 && p.y < h.y + 1.9) {
        const l = Math.hypot(p.vx, p.vz) || 1, rolling = h.state === 'roll' && h.invuln;
        p.hitSet.add(h);
        const dealt = DMG.hero ? DMG.hero(p.dmg, { from: p, knock: p.knock, dirX: p.vx / l, dirZ: p.vz / l, source: p.kind, element: p.element }) : false;
        if (p.onHit) p.onHit(p, h);
        if (!p.pierce && !rolling) { p.dead = true; impact(p, 'hit', h); if (!p.def.impact) impactSparks(p); }      // a dodge roll lets it fly past
        if (!dealt && rolling) bus.emit('dodge', { p });
      }
    }
    if (p.dead) { kill(p, i); continue; }
    if (p.lightSrc) { p.lightSrc.x = p.x; p.lightSrc.y = p.y; p.lightSrc.z = p.z; }
  }
}

// ============================================================================================ drawing
/** Draw projectiles, frost decals and the hero's weapon effects (nocked arrow, staff orb) into their batches. */
export function drawProjectiles(dt) {
  for (const p of G.projectiles) {
    if (p.delay > 0) continue;
    if (p.def.draw) { p.def.draw(p, B); continue; }
    const vis = p.visual || p.def.visual;
    if (vis === 'arrow') {
      const hv = Math.hypot(p.vx, p.vz), stuck = p.grounded || p.blocked;
      const yaw = stuck && p.stuckYaw !== undefined ? p.stuckYaw : Math.atan2(p.vx, p.vz);
      const pitch = stuck ? (p.pitchStuck !== undefined ? p.pitchStuck : (p.pitchStuck = clamp(-Math.atan2(p.vy, hv), -1.1, 1.1))) : -Math.atan2(p.vy, hv);
      const st = p.stickTime || p.def.stickTime || 3, fade = stuck ? clamp(1 - (p.stuckT - st) / 0.6, 0.01, 1) : 1;
      // a stuck arrow sits a little into what it hit (tip buried)
      const big = stuck ? 1 : p.ring ? 1.9 : 1.6;        // in flight: 1.6× thick (power-4 ring 1.9×), 1.3× long, so a shot reads at play zoom
      const M1 = xf(MS[30], null, p.x, p.y, p.z, 0, yaw, 0), M2 = xf(MS[31], M1, 0, 0, stuck ? -0.12 : 0, pitch, 0, 0, fade * big, fade * big, fade * (stuck ? 1 : 1.3));
      B.arrow.put(M2, 0, p.tint || null);
      // a thin bright streak behind a flying arrow: a 0.75 u arrow is a few texels at play zoom, the streak reads
      if (!stuck && hv > 4) {
        // a bright streak behind a flying arrow; the power-4 ring's arrows get a long gold one so the volley reads as
        // spokes radiating from the hero, not scattered sticks
        const l = hv || 1, c = p.owner === 'hero' ? (p.ring ? [1.9, 1.5, 0.7] : [1.5, 1.35, 1.0]) : [1.6, 0.5, 0.5], n = p.ring ? 6 : 2, st = p.ring ? 0.28 : 0.35;
        for (let k = 1; k <= n; k++) fxGlow(p.x - p.vx / l * st * k, p.y, p.z - p.vz / l * st * k, (p.ring ? 0.42 : 0.3) - (p.ring ? 0.05 : 0.08) * k, c, 0.07, { size1: 0.06 });
      }
    } else if (vis === 'slash') {
      const u = sat(p.travelled / p.range), yaw = Math.atan2(p.vx, p.vz), grow = lerp(0.75, 1.3, u), thin = 1 - u * u * 0.85;
      const M1 = xf(MS[30], null, p.x, p.y, p.z, 0, yaw, p.mirror ? -0.18 : 0.18), M2 = xf(MS[31], M1, 0, 0, 0, 0, 0, 0, grow * (p.mirror ? -1 : 1), thin, grow * thin);
      B.slash.put(M2, 0, p.tint || null);
      if (Math.random() < 0.7) fxGlow(p.x + (Math.random() - 0.5) * 0.7, p.y, p.z + (Math.random() - 0.5) * 0.7, 0.35, [0.5, 0.6, 0.85], 0.15);
    } else if (vis === 'orb') {
      const c = p.color || p.def.color;
      if (p.def.core) {
        // round 2 (M1): ~3× bigger. Two tones: a white-hot core (mesh) inside a stepped coloured halo, 5 fading
        // copies behind it (light at the head of a spell, readable at play zoom).
        const s = 0.22 + 0.025 * Math.sin(p.age * 30);
        B.orbCore.put(xf(MS[30], null, p.x, p.y, p.z, p.age * 7, p.age * 5, 0, s, s, s), 0, c.map((v) => Math.min(1.9, v * 0.45 + 0.75)));
        // additive layers stay dim so they sum to the element colour instead of washing to white
        fxGlow(p.x, p.y, p.z, 1.2, c.map((v) => v * 0.5), 0.05, { size1: 1.1 });
        fxGlow(p.x, p.y, p.z, 1.9, c.map((v) => v * 0.2), 0.05, { size1: 1.8 });
        const H = p.hist || [];
        for (let k = 1; k < H.length; k++) { const q = H[k], f = 1 - k / H.length; fxGlow(q[0], q[1], q[2], 0.9 * f + 0.2, c.map((v) => v * (0.2 + 0.3 * f)), 0.05, { size1: 0.75 * f + 0.15, a: 0.5 + 0.5 * f }); }
        if (Math.random() < 0.6) fxGlow(p.x, p.y, p.z, 0.6, c.map((v) => v * 0.4), p.trail || 0.35, { size1: 0.05, vy: 0.2 });
      } else {
        fxGlow(p.x, p.y, p.z, (p.size || 0.5) * 1.6, c, 0.06);
        if (Math.random() < 0.8) fxGlow(p.x, p.y, p.z, (p.size || 0.5), c.map((v) => v * 0.6), p.trail || 0.35, { size1: 0.05, vy: 0.2 });
      }
    } else if (vis === 'fireball') {
      // fire: a flickering yellow core inside a wide orange-red halo, flame tongues trailing behind (red at the tail)
      const fl = 1 + 0.12 * Math.sin(p.age * 37) + 0.06 * Math.sin(p.age * 61), s = 0.2 * fl, ring = p.ring ? 0.75 : 1;
      B.orbCore.put(xf(MS[30], null, p.x, p.y, p.z, p.age * 7, p.age * 5, 0, s * ring, s * ring, s * ring), 0, [2.3, 1.7, 0.45]);
      fxGlow(p.x, p.y, p.z, 1.35 * fl * ring, [1.3, 0.42, 0.06], 0.05, { size1: 1.2 * ring });
      fxGlow(p.x, p.y, p.z, 2.1 * ring, [0.55, 0.14, 0.02], 0.05, { size1: 1.9 * ring });
      const H = p.hist || [];
      for (let k = 1; k < H.length; k++) { const q = H[k], f = 1 - k / H.length; fxGlow(q[0], q[1] + 0.05 * k, q[2], (0.95 * f + 0.25) * ring, [1.4 * f + 0.3, 0.45 * f * f + 0.05, 0.03], 0.05, { size1: (0.8 * f + 0.15) * ring, a: 0.55 + 0.45 * f }); }
    } else if (vis === 'shard') {
      // ice: a faceted crystal pointing along its flight, spinning on its long axis; a faint cold halo only
      const hv = Math.hypot(p.vx, p.vz), yaw = Math.atan2(p.vx, p.vz), pitch = -Math.atan2(p.vy, hv || 1), s = p.ring ? 1.1 : 1.45;
      const M1 = xf(MS[30], null, p.x, p.y, p.z, 0, yaw, 0), M2 = xf(MS[31], M1, 0, 0, 0, pitch, 0, p.age * 11, s, s, s);
      B.iceShard.put(M2, 0, [1.25, 1.6, 1.9]);
      fxGlow(p.x, p.y, p.z, 0.9, [0.12, 0.35, 0.6], 0.05, { size1: 0.85 });
      const H = p.hist || [];
      for (let k = 2; k < H.length; k += 2) { const q = H[k], f = 1 - k / H.length; fxGlow(q[0], q[1], q[2], 0.3 * f + 0.12, [0.45 * f, 0.9 * f, 1.3 * f], 0.05, { size1: 0.2 }); }
    } else if (vis === 'whirl') {
      // whirlwind: a pale green funnel of three spinning blade rings, wider at the top, with a spiral of motes
      const c = p.color || p.def.color, gy = G.world.heightAt(p.x, p.z), k0 = p.ring ? 0.8 : 1;
      for (let k = 0; k < 3; k++) {
        const s = (0.55 + k * 0.38) * k0, y = gy + 0.25 + k * 0.5;
        B.whirl.put(xf(MS[30], null, p.x, y, p.z, 0, p.age * (14 - k * 3), 0, s, 1, s), 0, c);
      }
      for (let k = 0; k < 2; k++) { const a = p.age * 13 + k * Math.PI, u = (p.age * 1.7 + k * 0.5) % 1, r = (0.35 + 0.75 * u) * k0; fxPart(p.x + Math.cos(a) * r, gy + 0.2 + u * 1.5, p.z + Math.sin(a) * r, { life: 0.12, size: 0.1, size1: 0.05, col: [0.75, 1.5, 0.85], type: 1 }); }
      if (Math.random() < 0.8) fxGlow(p.x, gy + 0.8, p.z, 0.9 * k0, [0.3, 0.6, 0.35], 0.15);
    }
  }
  // scorch marks (fire) and ice shard pieces
  for (const f of SCORCH) {
    const u = f.t / f.life, s = f.s * Math.min(1, f.t * 12) * (u > 0.75 ? Math.max(0.01, 1 - (u - 0.75) / 0.25) : 1);
    B.scorch.put(xf(MS[30], null, f.x, f.y, f.z, 0, f.rot, 0, s, 1, s), 0, u < 0.3 ? [1.6 - u * 2, 1.2 - u, 1.0] : null);
  }
  for (const b of ICEBITS) { const s = 0.45 * b.s * (1 - Math.max(0, b.t / b.life - 0.6) / 0.4); B.iceShard.put(xf(MS[30], null, b.x, b.y, b.z, b.rx, b.ry, 0, s, s, s), 0, [1.3, 1.65, 1.95]); }
  // frost decals: grow in, hold, shrink and sink out
  for (const f of FROST) {
    const u = f.t / f.life, s = f.s * Math.min(1, f.t * 8) * (u > 0.8 ? Math.max(0.01, 1 - (u - 0.8) / 0.2) : 1);
    B.frost.put(xf(MS[30], null, f.x, f.y, f.z, 0, f.rot, 0, s, s, s), 0, null);
  }
  drawHeroWeaponFx();
}
const ELEMENT_TINT = { fire: [2.2, 0.85, 0.2], ice: [0.75, 1.45, 2.1], wind: [0.85, 1.5, 0.95] };
function drawHeroWeaponFx() {
  const h = G.hero; if (!h || h.hidden || h.dead) return;
  if (h.state === 'bow' && !h.released) {
    // nocked arrow from the drawing hand toward the bow grip
    const a = RIGOUT.hand, b = RIGOUT.grip, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, hl = Math.hypot(dx, dz) || 1;
    B.arrow.put(xf(MS[30], null, (a.x + b.x) / 2 + dx / hl * 0.12, (a.y + b.y) / 2, (a.z + b.z) / 2 + dz / hl * 0.12, -Math.atan2(dy, hl), Math.atan2(dx, dz), 0), 0, null);
  }
  if (h.weapon === 'staff') {
    // element orb at the staff tip: small while carried, grows through the cast
    // a small gem at the staff tip while carried; during the cast the spell orb sits in the forward (left) hand and
    // grows from ~4 px to ~12 px with the charge (M5), with a stepped halo
    const c = ELEMENT_TINT[h.element] || [1.2, 1.1, 0.9], casting = h.state === 'cast' && !h.castRel, k = casting ? (h.castK || 0) : 0;
    const tip = RIGOUT.tip;
    B.orbCore.put(xf(MS[30], null, tip.x, tip.y + 0.04, tip.z, G.time * 3, G.time * 4, 0, 0.06, 0.06, 0.06), 0, c.map((v) => Math.min(1.7, v * 0.7 + 0.3)));
    if (casting) {
      const hd = RIGOUT.handL, fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), s = (0.07 + 0.18 * k) * (1 + 0.08 * Math.sin(G.time * 24));
      const ox = hd.x + fx * (0.1 + s), oy = hd.y + 0.02, oz = hd.z + fz * (0.1 + s);
      B.orbCore.put(xf(MS[29], null, ox, oy, oz, G.time * 3, G.time * 4, 0, s, s, s), 0, c.map((v) => Math.min(1.9, v * 0.45 + 0.75)));
      fxGlow(ox, oy, oz, 0.35 + 1.1 * k, c.map((v) => v * 0.45), 0.06);
    }
  }
}
export const frostCount = () => FROST.length;
