// Game rules: hero controller, input map, roll, skills (FIFO slots), sword, power, damage, pickups, checkpoints,
// death and respawn, goal. scenewright-gameplay loop-input.md (fixed steps, action map, buffers), movement-collision.md
// (slide along obstacles), scenewright-animation game-feel.md §2 (action-anime numbers), §6 (time-scale stack, graded hit-stop).
//
// API for the other builders (all exported):
//   SKILLS, gainSkill(id), selectSlot(i), cycleSlot(d), activeSkill(), powerMult(), sideBySide(n), SWORD: js/skills.js
//                  (re-exported here; the skills registry and every skill's logic live there)
//   damageMonster(m, amount, { from, knock, dirX, dirZ, element, kind }) → dealt
//   damageHero(amount, { from, knock, dirX, dirZ, source, element }) → bool (false when blocked by i-frames / god)
//   killMonster(m, opts), spawnPickup(kind, x, z, { skill, vx, vz }), setDropRoller(fn(m) → [[kind, opts]...])
//   hitStop(weight 'light'|'heavy'|'finisher'), TS (time-scale stack), powerMult(), heroAimDir()
//   INPUT + inputKey(code, down), inputPointer(sx, sy), inputButton(down): the one input path (DOM and reels)
//   fireSlot(i, dir|null), holdSlot(i, down, dir|null), takeSkill(): touch buttons (touch.js) call these
//
// Round 2 data contract (HUD, touch, audio read these; nothing here draws HUD):
//   G.pickPrompt = { id, name, replacesId, replacesName, slot, dup, left, hide, x, z } | null   (nearest skill orb ≤ 1.6 u;
//                  replacesId null while a slot is free; slot = 0-based slot the skill lands in; dup = already held,
//                  F gives +3 coins; left = seconds before the orb vanishes)
//   G.slotCd[i] = { id, cd, cdMax, busy }   cd = seconds until slot i can fire (the hero does one action at a time),
//                  cdMax = length of the action that blocks it, busy = slot i's skill is the action running now
//   G.slotHeld[i] = bool (key or touch button held: repeat fire)
//   G.power 0..4 (4 = ring), G.weave = { skill, lastT, t, active, flash, count }: t = seconds left in which a hit of a
//                  different skill gets +30 % (active = t > 0), flash = 0.6 → 0 after a weave hit
//   G.hero.facing = { x, z } (unit, movement direction; last one when idle), G.hero.cast = { id, t, total, k }
//   bus 'hit' { m, amount, base, mult, weave, skill, element, kind, x, z }: amount = dealt, base = before weakness and
//                  weave, mult = weakness multiplier (≥ 1.3 weak, ≤ 0.7 resist), weave = +30 % applied
//   bus 'burnTick' { m, amount, x, z } (fire burn tick), 'take' { id, dup }, 'orbExpire' { p }; orb p.left / p.blink / p.hide
//   Staff effects (user notes 2026-11-27): monsters only, never a boss, none stacking: m.burn { next, end, dmg } |
//   null, m.slowT / m.slowK, m.pushT (+ m.pvx / m.pvz, the push velocity monsters.js adds to the move); statusTick(m, dt).
import * as THREE from 'three';
import { G, bus, clamp, lerp, sat, damp, angDiff, dist2, swapRemove, PI, TAU } from './state.js';
import { createActionBuffer } from './lib/game-core.js';
import { CAM, R, addTrauma, followTarget, screenToGround, setZoom } from './render.js';
import { PartBatch, xf, MS, shatter, poseMonster, RIGOUT } from './actors.js';
import { fxSparks, fxDust, fxGlow, fxTrail, fxLight, fxRing, fxPart } from './fx.js';
import { spawnProjectile, setDamageHooks } from './projectiles.js';
import { SKILLS, SKILL_IDS, STAFF, activeSkill, gainSkill, selectSlot, cycleSlot, syncWeapon, actionAllowsRoll, skillsTick, actionTiming } from './skills.js';
import { sfx, initAudio } from './audio.js';
import { COL } from './look.js';
import { L, mulC, gDome } from './soup.js';
import { initPickups } from './pickups.js';
// trait tips go through the bus ('traitTip' {key}, monsters.js): importing monsters.js here would run drops.js before this module

const SQ = Math.SQRT1_2;
export const HERO = { hp: 100, speed: 5.2, accel: 28, decel: 26, r: 0.38, roll: { dur: 0.32, speed: 6.5, iframes: [0.05, 0.28], cooldown: 0.55 }, hurtInvuln: 1.0, pickupR: 0.95, magnetR: 1.5 };
export { SKILLS, SKILL_IDS, activeSkill, gainSkill, selectSlot, cycleSlot, powerMult, sideBySide, SWORD, BOW, STAFF, SPELLS, POWER, volley } from './skills.js';

// ============================================================================================ time-scale stack
// Every system asks for a scale with a real-time duration and eased ends; the lowest active scale wins (game-feel §6).
export const TS = {
  list: [],
  push(scale, dur, inT = 0.008, outT = 0.03) { this.list.push({ scale, t0: G.realTime, dur, inT, outT }); },
  value() {
    let v = 1; const now = G.realTime;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i], t = now - e.t0;
      if (t > e.dur + e.outT) { this.list.splice(i, 1); continue; }
      const k = t < e.inT ? t / e.inT : t > e.dur ? 1 - (t - e.dur) / e.outT : 1;
      v = Math.min(v, lerp(1, e.scale, sat(k)));
    }
    return v;
  },
  clear() { this.list.length = 0; },
};
export function hitStop(weight = 'light') {
  if (weight === 'finisher') TS.push(0.05, 0.12); else if (weight === 'heavy') TS.push(0.08, 0.065); else TS.push(0.15, 0.035);
}

// ============================================================================================ input (one path)
export const INPUT = { keys: new Set(), sx: -1, sy: -1, pointer: false, button: false, buf: createActionBuffer({ window: 0.3 }), source: 'none', touchHeld: [false, false, false], slotDir: [null, null, null] };
const KEYMAP = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
/** Keyboard path (DOM handlers and reels both call this). */
export function inputKey(code, down) {
  if (down) { if (INPUT.keys.has(code)) return; INPUT.keys.add(code); } else { INPUT.keys.delete(code); return; }
  const t = G.time;
  if (code === 'Space') INPUT.buf.press('roll', t);
  else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') { const i = +code.slice(5) - 1; INPUT.slotDir[i] = null; INPUT.buf.press('slot' + i, t); }   // fire that slot toward the facing
  else if (code === 'KeyF') takeSkill();
  else if (code === 'KeyQ') cycleSlot(-1); else if (code === 'KeyE') cycleSlot(1);
  else if (code === 'Equal' || code === 'NumpadAdd') setZoom(CAM.zoomT * 1.1); else if (code === 'Minus' || code === 'NumpadSubtract') setZoom(CAM.zoomT / 1.1);
}
/** Pointer path: device-pixel screen position (aims the hero). */
export function inputPointer(sx, sy) { INPUT.sx = sx; INPUT.sy = sy; INPUT.pointer = true; }
/** Primary button path: press uses the active skill (buffered), holding repeats sword swings. */
export function inputButton(down) { if (down && !INPUT.button) INPUT.buf.press('use', G.time); INPUT.button = down; }
export function clearInput() { INPUT.keys.clear(); INPUT.button = false; INPUT.buf.clear(); INPUT.touchHeld.fill(false); }
/** Touch: fire slot i once, toward `dir` ({x, z} world direction) or, when null, toward the hero's facing (+ aim assist). */
export function fireSlot(i, dir = null) { if (i < 0 || i > 2) return; INPUT.slotDir[i] = dir ? { x: dir.x, z: dir.z } : null; INPUT.buf.press('slot' + i, G.time); }
/** Touch: hold a slot button (repeats like a held 1–3 key). */
export function holdSlot(i, down, dir = null) { if (i < 0 || i > 2) return; if (down && !INPUT.touchHeld[i]) fireSlot(i, dir); INPUT.touchHeld[i] = !!down; if (dir) INPUT.slotDir[i] = { x: dir.x, z: dir.z }; }
const slotHeld = (i) => INPUT.keys.has('Digit' + (i + 1)) || INPUT.touchHeld[i];

// ============================================================================================ hero
export function createHero(x, z) {
  const W = G.world;
  const h = G.hero = {
    x, z, y: W.heightAt(x, z), vx: 0, vz: 0, yaw: Math.atan2(-SQ, -SQ), r: HERO.r, hp: HERO.hp, maxHp: HERO.hp,
    state: 'idle', stateT: 0, phase: 0, speedK: 0, combo: 0, swingT: 0, weapon: 'sword', flash: 0, invuln: false, hurtT: 0,
    rollT: 0, rollCd: 0, rollDX: 0, rollDZ: 0, kx: 0, kz: 0, dead: false, deadT: 0, action: null, queued: false,
    cloakA: 0.1, cloakB: 0.15, cloakV: 0, scarfA: 0, scarfB: 0, scarfV: 0, bank: 0, lean: 0, lastYaw: 0, aimX: x, aimZ: z - 1,
    facing: { x: -SQ, z: -SQ }, actSlot: -1, actMode: null, actTarget: null,
  };
  syncWeapon();
  return h;
}
export function heroAim() { const h = G.hero; return { x: h.aimX, z: h.aimZ }; }
export function heroAimDir(h = G.hero) { const dx = h.aimX - h.x, dz = h.aimZ - h.z, l = Math.hypot(dx, dz); return l > 0.05 ? { x: dx / l, z: dz / l } : { x: Math.sin(h.yaw), z: Math.cos(h.yaw) }; }
export const aimYaw = (h, aim) => { const dx = aim.x - h.x, dz = aim.z - h.z; return Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : h.yaw; };
export const turnToward = (yaw, target, rate, dt) => { const d = angDiff(yaw, target); return yaw + clamp(d, -rate * dt, rate * dt); };

// ============================================================================================ two ways to fire
// Mouse: the active slot toward the cursor (the hero turns to the cursor for that action only). Keys 1–3 (and touch
// buttons): that slot toward the facing, with a soft aim assist: the nearest live monster within ±20° and in range.
export const ASSIST = { cone: 20 * PI / 180 };
const SPELL_SPEED = { fire: 16, ice: 18, wind: 8 };
const assistRange = (sk) => (sk.weapon === 'sword' ? (G.power ? 5.2 : 3.2) : sk.weapon === 'bow' ? 14 : 20);
export function assistTarget(h, dir, sk) {
  let best = null, bd = 1e9; const R = assistRange(sk), base = Math.atan2(dir.x, dir.z);
  for (const m of G.monsters) {
    if (m.dead || m.st === 'appear' || m.st === 'dormant' || m.dummy && !m.assist) continue;
    const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz) - (m.r || 0.5);
    if (d > R || Math.abs(angDiff(base, Math.atan2(dx, dz))) > ASSIST.cone) continue;
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}
/** Where the running action points now: the cursor (mouse), the assisted target, or the facing (keys, touch). */
export function actionAim(h = G.hero) {
  if (h.actMode !== 'key') return heroAim();
  const t = h.actTarget;
  if (t && !t.dead) {
    // a little lead on a moving target for shots and spells (the projectile's flight time, 70 %)
    const sk = SKILLS[h.actId], sp = sk && sk.weapon === 'bow' ? 24 : sk && sk.weapon === 'staff' ? (SPELL_SPEED[h.actId] || 13) : 0;
    const lead = sp ? Math.hypot(t.x - h.x, t.z - h.z) / sp * 0.7 : 0; return { x: t.x + (t.vx || 0) * lead, z: t.z + (t.vz || 0) * lead };
  }
  const d = INPUT.slotDir[h.actSlot] || h.facing; return { x: h.x + d.x * 6, z: h.z + d.z * 6 };
}
/** Re-pick the assisted target for a chained swing or shot (keys); the cursor for the mouse. */
export function nextAim(h = G.hero) {
  if (h.actMode === 'key') { const sk = SKILLS[h.actId] || SKILLS.sword; h.actTarget = assistTarget(h, INPUT.slotDir[h.actSlot] || h.facing, sk); }
  return actionAim(h);
}
/** Should the running action chain into the same skill again? (a fresh press of the same slot, or the slot held) */
export function chainRequest(h, holdOk = true) {
  const i = h.actSlot; if (i < 0 || G.slots[i] !== h.actId || INPUT.buf.peek('roll', G.time)) return false;
  if (h.actMode === 'key') { if (INPUT.buf.consume('slot' + i, G.time)) return true; return holdOk && slotHeld(i); }
  if (G.activeSlot !== i) return false;
  if (INPUT.buf.consume('use', G.time)) return true;
  return holdOk && INPUT.button && h.actId === 'sword';
}
function startAction(h, slot, mode) {
  const id = G.slots[slot], sk = SKILLS[id]; if (!sk) return false;
  h.actSlot = slot; h.actMode = mode; h.actId = id; h.actTarget = null;
  h.weapon = sk.weapon; h.element = sk.element || null;                 // a key cast draws that slot's weapon for the action
  if (mode === 'key') h.actTarget = assistTarget(h, INPUT.slotDir[slot] || h.facing, sk);
  if (sk.use(h, actionAim(h))) { h.action = h.action || sk; return true; }
  return false;
}

function setState(h, s) { h.state = s; h.stateT = 0; }
function clearAct(h) { h.actSlot = -1; h.actMode = null; h.actTarget = null; syncWeapon(true); }
export function endAction(h) { h.action = null; setState(h, 'idle'); clearAct(h); }
export function cancelAction(h) { if (h.action && h.action.cancel) h.action.cancel(h); h.action = null; setState(h, 'idle'); clearAct(h); }

/** Hero step (fixed dt in game time). */
export function updateHero(dt) {
  const h = G.hero, W = G.world; if (!h) return;
  h.stateT += dt; h.flash = Math.max(0, h.flash - dt * 6);
  h.rollCd = Math.max(0, h.rollCd - dt); h.hurtT = Math.max(0, h.hurtT - dt);
  skillsTick(h);
  // aim from the pointer, on the ground plane at the hero's height
  if (INPUT.pointer && R.cam) { const g = screenToGround(INPUT.sx, INPUT.sy, h.y + 0.6); h.aimX = g.x; h.aimZ = g.z; }
  if (h.dead) { h.deadT += dt; h.vx = damp(h.vx, 0, 6, dt); h.vz = damp(h.vz, 0, 6, dt); moveHero(h, dt, W); return; }
  // move intent, camera-relative: W = up the screen (−a/√2 in x and z)
  let mx = 0, mz = 0; const K = INPUT.keys, on = (k) => [...K].some((c) => KEYMAP[c] === k);
  if (on('up')) { mx -= SQ; mz -= SQ; } if (on('down')) { mx += SQ; mz += SQ; } if (on('right')) { mx += SQ; mz -= SQ; } if (on('left')) { mx -= SQ; mz += SQ; }
  const ml = Math.hypot(mx, mz); if (ml > 0) { mx /= ml; mz /= ml; h.facing.x = mx; h.facing.z = mz; }   // facing = movement direction
  // roll (buffered; cancels cast and swing recovery)
  if (h.state !== 'roll' && h.rollCd <= 0 && h.state !== 'hurt' && INPUT.buf.peek('roll', G.time) && actionAllowsRoll(h) && INPUT.buf.consume('roll', G.time)) {
    if (h.action && h.state === 'cast') cancelAction(h); else if (h.action) { h.action = null; clearAct(h); }
    const dx = ml > 0 ? mx : Math.sin(h.yaw), dz = ml > 0 ? mz : Math.cos(h.yaw);
    setState(h, 'roll'); h.rollDX = dx; h.rollDZ = dz; h.rollCd = HERO.roll.cooldown; h.yaw = Math.atan2(dx, dz);
    G.stats.rolls++; bus.emit('roll', { x: h.x, z: h.z }); sfx('roll', h.x, h.z); fxDust(h.x, h.y, h.z, 7, { vx: -dx * 1.5, vz: -dz * 1.5 });
  }
  // fire: a pressed 1–3 key (that slot toward the facing), else a click (the active slot toward the cursor), else a held
  // key / touch button (repeat), else the held mouse button for the sword (hold = combo, as before)
  if (h.state === 'idle' || h.state === 'run') {
    let slot = -1, mode = null;
    for (let i = 0; i < 3 && slot < 0; i++) if (INPUT.buf.peek('slot' + i, G.time)) { INPUT.buf.consume('slot' + i, G.time); if (i < G.slots.length) { slot = i; mode = 'key'; } }
    if (slot < 0 && INPUT.buf.consume('use', G.time)) { slot = G.activeSlot; mode = 'mouse'; }
    for (let i = 0; i < Math.min(3, G.slots.length) && slot < 0; i++) if (slotHeld(i)) { slot = i; mode = 'key'; }
    if (slot < 0 && INPUT.button && activeSkill().id === 'sword') { slot = G.activeSlot; mode = 'mouse'; }
    if (slot >= 0) startAction(h, slot, mode);
  }
  if (h.action && h.action.update && h.state !== 'roll' && h.state !== 'hurt') h.action.update(h, dt);
  // speed by state
  let maxV = HERO.speed, ctrl = 1;
  if (h.state === 'swing') maxV *= 0.22; else if (h.state === 'bow') maxV *= 0.5; else if (h.state === 'cast') maxV *= STAFF.walk; else if (h.state === 'hurt') ctrl = 0;
  h.invuln = h.hurtT > 0;
  if (h.state === 'roll') {
    const t = h.stateT; h.invuln = h.invuln || (t >= HERO.roll.iframes[0] && t <= HERO.roll.iframes[1]);
    h.vx = h.rollDX * HERO.roll.speed; h.vz = h.rollDZ * HERO.roll.speed;
    if (t >= HERO.roll.dur) { setState(h, ml > 0 ? 'run' : 'idle'); fxDust(h.x, h.y, h.z, 4); }
  } else {
    const tx = mx * maxV * ctrl, tz = mz * maxV * ctrl, dvx = tx - h.vx, dvz = tz - h.vz, dl = Math.hypot(dvx, dvz);
    const acc = (ml > 0 ? HERO.accel * (Math.hypot(h.vx, h.vz) < 3 ? 1.6 : 1) : HERO.decel) * dt;
    if (dl > 0) { const k = Math.min(1, acc / dl); h.vx += dvx * k; h.vz += dvz * k; }
    // face the facing (move direction; turn rate falls with speed), unless an action owns the yaw: after a mouse attack
    // the hero turns back from the cursor to the facing
    if (h.state === 'idle' || h.state === 'run') h.yaw = turnToward(h.yaw, Math.atan2(h.facing.x, h.facing.z), ml > 0 ? lerp(18, 11, h.speedK) : 12, dt);
    if (h.state === 'idle' && ml > 0) setState(h, 'run'); else if (h.state === 'run' && ml === 0 && Math.hypot(h.vx, h.vz) < 0.4) setState(h, 'idle');
    if (h.state === 'hurt' && h.stateT > 0.28) setState(h, 'idle');
  }
  moveHero(h, dt, W);
  // procedural secondary motion: cloak and scarf springs, banking, lean
  const sp = Math.hypot(h.vx, h.vz); h.speedK = sat(sp / HERO.speed);
  const yr = angDiff(h.lastYaw, h.yaw) / Math.max(dt, 1e-4); h.lastYaw = h.yaw;
  h.bank = damp(h.bank, clamp(-yr * h.speedK * 0.04, -0.38, 0.38), 10, dt);
  const cTarget = 0.12 + h.speedK * 0.95 + (h.state === 'roll' ? 0.8 : 0), cK = 60, cD = 9;
  h.cloakV += ((cTarget - h.cloakA) * cK - h.cloakV * cD) * dt; h.cloakA += h.cloakV * dt; h.cloakB = damp(h.cloakB, h.cloakA * 0.7 + 0.1 + Math.sin(G.time * 9) * 0.05 * h.speedK, 7, dt);
  h.scarfV += ((h.speedK * 0.9 - h.scarfA) * 40 - h.scarfV * 6) * dt; h.scarfA += h.scarfV * dt; h.scarfB = Math.sin(G.time * 11) * 0.25 * h.speedK + clamp(yr * 0.02, -0.4, 0.4);
  // stride phase from distance (stride match), footsteps on each foot plant
  if (h.state === 'run' || h.state === 'cast') {
    const before = Math.floor(h.phase / PI); h.phase += sp * dt * (PI / 1.05);
    if (Math.floor(h.phase / PI) !== before && sp > 1.5) { bus.emit('step', { x: h.x, z: h.z }); sfx('step', h.x, h.z, { gain: 0.5, detail: true }); if (Math.random() < 0.5) fxDust(h.x, h.y, h.z, 2, { size: 0.2, a: 0.35 }); }
  } else h.phase = damp(h.phase, Math.round(h.phase / PI) * PI, 10, dt);
  // invariant: never outside the corridor
  if (!W.corridorContains(h.x, h.z) && W.excess(h.x, h.z) > h.r) G.stats.heroOutsideCorridor++;
  h.hidden = h.hurtT > 0 && Math.floor(h.hurtT / 0.07) % 2 === 1;
}
function moveHero(h, dt, W) {
  h.kx = damp(h.kx, 0, 8, dt); h.kz = damp(h.kz, 0, 8, dt);
  let x = h.x + (h.vx + h.kx) * dt, z = h.z + (h.vz + h.kz) * dt;
  const r = W.resolveCircle(x, z, h.r); x = r.x; z = r.z;
  const ax = (x - h.x) / Math.max(dt, 1e-5), az = (z - h.z) / Math.max(dt, 1e-5);
  if (r.hit && h.state !== 'roll') {                                    // keep most of the speed along walls
    // ...but never more than it had: a large push out of an obstacle read as speed made the hero run away (balance
    // reel: 18 u/s, then 480 u off the map in one step)
    const v0 = Math.max(HERO.speed, Math.hypot(h.vx, h.vz)); h.vx = lerp(h.vx, ax, 0.5); h.vz = lerp(h.vz, az, 0.5);
    const v1 = Math.hypot(h.vx, h.vz); if (v1 > v0) { h.vx *= v0 / v1; h.vz *= v0 / v1; }
  }
  const kl = Math.hypot(h.kx, h.kz); if (kl > 14) { h.kx *= 14 / kl; h.kz *= 14 / kl; }
  h.x = x; h.z = z;
  const gy = W.heightAt(x, z); h.y = gy > h.y ? damp(h.y, gy, 40, dt) : damp(h.y, gy, 25, dt);
}

// ============================================================================================ damage
// Weakness table (brief §4, round 2): multiplier on the hero's hits per monster kind and skill. The golem's row is its
// stone skin outside the punish windows (slam recovery, the throw, the end of a roar); inside them every skill deals
// full damage. Skill families: sword (and its wind slashes), bow, fire (and its splash and burn), ice, wind.
export const WEAK = {
  slime: { fire: 1.6, bow: 0.8 },
  goblin: { bow: 1.2 },
  archer: { sword: 1.3, bow: 0.6 },
  imp: { fire: 0.25, ice: 1.6 },
  bat: { sword: 0.7, bow: 1.5, wind: 1.6 },
  wisp: { bow: 0.5, wind: 1.8, ice: 1.2 },
  golem: { sword: 0.5, bow: 0.4, fire: 0.5, ice: 1.2, wind: 0.3 },
};
export const WEAVE = { bonus: 1.3, window: 2, volley: 0.12 };
// Staff effects (user notes 2026-11-27): on monsters only, never on a boss (the boss takes the spell's direct damage
// with its weakness / stone-skin row), and none of them stacks:
//   fire  = burn for 2 s after the hit, one tick per second (2 ticks of 3, × the fire multiplier); a new hit only
//           restarts the 2 s (the tick clock keeps running), never a second burn;
//   ice   = 45 % slower for 2.5 s; a new hit only refreshes the time, never slower (the third-chill freeze is gone);
//   wind  = a small push-back, 1.25 u over 0.25 s, eased out; none while a push runs, and only a whirlwind's first tick
//           on a monster pushes (its later ticks and the other whirlwinds of a volley do not).
export const BURN = { t: 2, every: 1, dmg: 3 };
export const SLOW = { t: 2.5, k: 0.45 };
export const PUSH = { dist: 1.25, dur: 0.25 };
export const EMBER = { t: 1.0 };                       // imp ember skin: a sword hit burns the hero 4 over 1 s (traps.js heroBurn)
/** Skill family of a hit from its damage options. */
export function skillOf(o) {
  if (o.skill) return o.skill === 'slash' ? 'sword' : o.skill;
  const k = o.kind; if (k === 'sword' || k === 'slash') return 'sword'; if (k === 'arrow') return 'bow';
  return o.element || null;
}
export function weakMult(m, skill) {
  if (!skill || (m.dummy && !m.weakAs)) return 1;
  if (m.boss && m.exposed) return 1;
  const t = WEAK[m.weakAs || m.kind]; return t && t[skill] !== undefined ? t[skill] : 1;
}
/** +30 % for the FIRST hit of a different skill within 2 s of another skill's hit; it resets once it lands (the next
 * hits of that skill, even in the same volley, are plain). */
function weaveCheck(skill) {
  const W = G.weave, now = G.time; if (!skill || !W) return false;
  let on = false;
  if (W.skill && W.skill !== skill && now - W.lastT <= WEAVE.window) { on = true; W.count++; W.flash = 0.6; }
  W.skill = skill; W.lastT = now;
  return on;
}
export function damageMonster(m, amount, o = {}) {
  if (!m || m.dead || m.invulnT > 0) return 0;
  const skill = skillOf(o), mult = weakMult(m, skill), weave = G.flags.noWeave ? false : weaveCheck(skill), base = amount;
  amount = Math.max(0, amount * mult * (weave ? WEAVE.bonus : 1) * (m.dmgTaken === undefined ? 1 : m.dmgTaken));
  m.hp -= amount; m.flash = 0.18; m.flinch = 1; G.stats.hits++;
  // a spell's own knock is replaced by its effect (whirlwind: the push below); a boss takes no knock from spells
  const spell = o.element === 'fire' || o.element === 'ice' || o.element === 'wind';
  const k = spell && (m.boss || o.element === 'wind') ? 0 : (o.knock === undefined ? 3 : o.knock) * (m.knockK === undefined ? 1 : m.knockK);
  if (k && o.dirX !== undefined) { m.kx = (m.kx || 0) + o.dirX * k; m.kz = (m.kz || 0) + o.dirZ * k; }
  if (!m.boss) {
    if (o.element === 'fire') applyBurn(m, mult);
    else if (o.element === 'ice') applySlow(m);
    else if (o.element === 'wind' && o.first !== false) applyPush(m, o.dirX || 0, o.dirZ || 0);
  }
  if (o.kind === 'sword' && m.kind === 'imp' && G.hero && !G.hero.dead) { const h = G.hero; h.burnT = Math.max(h.burnT || 0, EMBER.t); sfx('emberBurn', h.x, h.z); fxSparks(h.x, h.y + 1, h.z, 6, [2.2, 0.8, 0.2], { speed: 2.5 }); bus.emit('traitTip', { key: 'ember' }); }
  bus.emit('hit', { m, amount, base, mult, weave, skill, element: o.element, x: m.x, z: m.z, kind: o.kind });
  sfx((m.kind || 'monster') + 'Hurt', m.x, m.z);
  if (m.hp <= 0) killMonster(m, o);
  return amount;
}
function applyBurn(m, mult) {
  if (m.burn) { m.burn.end = G.time + BURN.t; return; }                       // restart the 2 s, never a second burn
  m.burn = { next: G.time + BURN.every, end: G.time + BURN.t, dmg: BURN.dmg * mult, n: 0 }; G.stats.burns = (G.stats.burns || 0) + 1;
}
function applySlow(m) {
  if (!(m.slowT > 0)) m.slowK = SLOW.k;                                        // a refresh keeps the same depth
  m.slowT = SLOW.t;
}
function applyPush(m, dx, dz) {
  if (m.pushT > 0) return;                                                     // no extra push while one runs
  const l = Math.hypot(dx, dz); if (l < 1e-6) return;
  if (m.pushT0 !== undefined && G.time - m.pushT0 < PUSH.dur - 1e-6) G.stats.statusStacked++;
  m.pushT = PUSH.dur; m.pushX = dx / l; m.pushZ = dz / l; m.pushT0 = G.time; m.pushN = (m.pushN || 0) + 1; G.stats.pushes = (G.stats.pushes || 0) + 1;
}
/** Per-step upkeep of the staff effects (monsters.js updateMonsters). Returns true when the burn killed the monster.
 * Also counts the invariants statusStacked (two burn ticks closer than 1 s, a slow deeper than 45 %, a push started
 * inside another) and bossStatusApplied (any burn, slow or push on a boss). */
export function statusTick(m, dt) {
  if (m.boss) { if ((m.burn || m.slowT > 0 || m.pushT > 0) && !m._bossFx) { m._bossFx = true; G.stats.bossStatusApplied++; } m.burn = null; m.slowT = 0; m.pushT = 0; m.pvx = m.pvz = 0; return false; }
  m.slowT = Math.max(0, (m.slowT || 0) - dt);
  if (m.slowT > 0) {
    if (m.slowK > SLOW.k + 1e-6) G.stats.statusStacked++;
    if (Math.random() < 0.2) fxPart(m.x + (Math.random() - 0.5) * (m.r || 0.5) * 1.6, m.y + (m.fly || 0) + (m.h || 1) * (0.5 + 0.6 * Math.random()), m.z + (Math.random() - 0.5) * (m.r || 0.5) * 1.6, { life: 0.7, size: 0.09, size1: 0.03, col: [1.3, 1.9, 2.4], type: 1, grav: 1.2, drag: 3 });
  }
  // push: velocity 2·dist/dur·(1 − u) over the push (eased out, integrates to PUSH.dist), dust at the feet
  if (m.pushT > 0) {
    const u = 1 - m.pushT / PUSH.dur, v = 2 * PUSH.dist / PUSH.dur * Math.max(0, 1 - u);
    m.pvx = m.pushX * v; m.pvz = m.pushZ * v; m.pushT = Math.max(0, m.pushT - dt);
    if (!m.def || !m.def.fly) { if (Math.random() < 0.45) fxDust(m.x - m.pushX * (m.r || 0.4), m.y, m.z - m.pushZ * (m.r || 0.4), 1, { size: 0.24, speed: 0.8, vx: -m.pushX * 1.2, vz: -m.pushZ * 1.2, a: 0.5 }); }
    else if (Math.random() < 0.3) fxPart(m.x, m.y + (m.fly || 0), m.z, { life: 0.3, size: 0.25, size1: 0.6, col: [0.8, 1.2, 0.9], a: 0.35, type: 3, add: false, drag: 3 });
  } else m.pvx = m.pvz = 0;
  const b = m.burn; if (!b) return false;
  // flames and embers on the body for as long as it burns
  const hb = (m.h || 1) * (m.scale || 1), y0 = m.y + (m.yOff || 0) + (m.fly || 0);
  if (Math.random() < 0.6) fxPart(m.x + (Math.random() - 0.5) * (m.r || 0.5) * 1.3, y0 + hb * (0.15 + 0.7 * Math.random()), m.z + (Math.random() - 0.5) * (m.r || 0.5) * 1.3, { vy: 1.6 + Math.random(), life: 0.38, size: 0.34, size1: 0.08, col: [2.8, 1.1 + 0.4 * Math.random(), 0.28], type: 0, drag: 1 });
  if (Math.random() < 0.08) fxGlow(m.x, y0 + hb * 0.5, m.z, 0.9 + 0.4 * (m.r || 0.5), [1.6, 0.55, 0.12], 0.14);
  if (Math.random() < 0.12) fxPart(m.x + (Math.random() - 0.5) * (m.r || 0.5), y0 + hb * 0.8, m.z + (Math.random() - 0.5) * (m.r || 0.5), { vx: (Math.random() - 0.5) * 0.8, vy: 2 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 0.8, life: 0.55, size: 0.07, size1: 0.02, col: [2.6, 1.3, 0.35], type: 1, grav: -0.5, drag: 1.5 });
  while (b && G.time >= b.next - 1e-6 && b.next <= b.end + 1e-6) {
    if (m.lastBurnTick !== undefined && G.time - m.lastBurnTick < BURN.every - 0.05) G.stats.statusStacked++;
    m.lastBurnTick = G.time; b.next += BURN.every; b.n++; G.stats.burnTicks = (G.stats.burnTicks || 0) + 1;
    m.hp -= b.dmg; m.flash = Math.max(m.flash || 0, 0.1);
    fxSparks(m.x, y0 + hb * 0.6, m.z, 4, [2.4, 1.0, 0.25], { speed: 2, size: 0.08 });
    bus.emit('burnTick', { m, amount: b.dmg, x: m.x, z: m.z });
    if (m.hp <= 0) { m.burn = null; killMonster(m, {}); return true; }
  }
  if (G.time > b.end + 1e-6 && b.next > b.end) m.burn = null;
  return false;
}
let dropRoller = defaultDrops;
export function setDropRoller(fn) { dropRoller = fn; }
export function killMonster(m, o = {}) {
  if (m.dead) return;
  m.dead = true; m.hp = 0; G.stats.kills++;
  const dx = o.dirX || 0, dz = o.dirZ || 0;
  shatter((e) => poseMonster(e.kind, e), m, [dx * 3.5, 2.6, dz * 3.5], { spread: 1.8 });
  fxSparks(m.x, m.y + 0.5, m.z, 6, [1.3, 1.2, 1.0], { speed: 3 });
  bus.emit('kill', { m, x: m.x, z: m.z, kind: m.kind });
  sfx((m.kind || 'monster') + 'Die', m.x, m.z);
  if (m.def && m.def.onDeath) m.def.onDeath(m, o);
  // drops leave in evenly spread directions (S2: a cluster must not land on one spot; updatePickups keeps them >= 0.9 u apart)
  if (!m.noDrops) { const list = dropRoller(m), n = list.length, a0 = G.rng() * TAU; list.forEach(([kind, opts], i) => { const a = a0 + i / Math.max(1, n) * TAU, v = n > 1 ? 1.9 + 0.5 * (i % 2) : 1.2; spawnPickup(kind, m.x, m.z, Object.assign({ vx: Math.cos(a) * v, vz: Math.sin(a) * v }, opts || {})); }); }
}
let sinceSkill = 0;
/** Placeholder drop table (monster builder may replace with setDropRoller): coin ~85 %, skill ~14 % (pity 7), power ~10 %, potion ~12 % (more when hurt). */
function defaultDrops(m) {
  const out = [], r = G.rng, h = G.hero;
  if (r() < 0.85) out.push(['coin', {}]);
  sinceSkill++;
  if (r() < 0.14 || sinceSkill >= 7) { sinceSkill = 0; const pool = SKILL_IDS.filter((s) => s !== 'sword'); out.push(['skill', { skill: pool[Math.floor(r() * pool.length)] }]); }
  if (r() < 0.1) out.push(['power', {}]);
  if (r() < (h && h.hp < h.maxHp * 0.5 ? 0.3 : 0.12)) out.push(['potion', {}]);
  return out;
}

export function damageHero(amount, o = {}) {
  const h = G.hero; if (!h || h.dead || G.phase !== 'play') return false;
  if (o.source === 'trap' && h.state === 'roll') { G.stats.trapBlockedByRoll++; return false; }   // traps ignore the whole roll (traps.js)
  if (G.flags.god || h.invuln) return false;
  if (o.source === 'trap' && h.state === 'roll') G.stats.trapHitsWhileRolling++;       // invariant: must stay 0 (traps ignore the whole roll above)
  h.hp = Math.max(0, h.hp - amount); h.hurtT = HERO.hurtInvuln; h.flash = 0.25; G.stats.hurts++;
  if (h.action && h.state === 'cast') cancelAction(h); else { h.action = null; clearAct(h); }
  setState(h, 'hurt');
  const k = o.knock === undefined ? 4 : o.knock; if (o.dirX !== undefined) { h.kx += o.dirX * k; h.kz += o.dirZ * k; }
  hitStop('light'); addTrauma(0.35);
  bus.emit('hurt', { amount, source: o.source, x: h.x, z: h.z }); sfx('hurt', h.x, h.z);
  if (h.hp <= 0) heroDies();
  return true;
}
function heroDies() {
  const h = G.hero; if (h.action && h.state === 'cast') cancelAction(h); h.dead = true; h.deadT = 0; h.action = null; clearAct(h); setState(h, 'dead');
  G.deaths++; G.power = 0; G.phase = 'dead'; TS.push(0.3, 0.9, 0.05, 0.4); addTrauma(0.5);
  bus.emit('death', {}); sfx('death', h.x, h.z);
}
function respawn() {
  const h = G.hero, cp = G.world.checkpoints[G.checkpoint];
  h.x = cp.spawnX; h.z = cp.spawnZ; h.y = G.world.heightAt(h.x, h.z); h.vx = h.vz = h.kx = h.kz = 0;
  h.hp = h.maxHp; h.dead = false; h.hurtT = 1.2; setState(h, 'idle'); h.action = null; clearAct(h); G.power = 0; G.phase = 'play';
  for (const p of G.projectiles) if (p.owner === 'enemy') p.life = 0;
  bus.emit('respawn', { i: G.checkpoint });
  followTarget(h.x, h.y + 0.8, h.z, 0, true);
}

// ============================================================================================ pickups
const SKILL_TINT = { sword: [1, 0.9, 0.7], bow: [0.7, 1.0, 0.5], fire: [1.3, 0.55, 0.3], ice: [0.55, 0.9, 1.4], wind: [0.8, 1.2, 1.0] };
// pickup visuals (bodies, ground rings) and ground marks live in pickups.js
export { initPickups, drawPickups } from './pickups.js';
export function spawnPickup(kind, x, z, o = {}) {
  const a = G.rng() * TAU, v = 1.4 + G.rng() * 1.6;
  const p = { kind, skill: o.skill, x, z, y: G.world.heightAt(x, z) + 0.6, vx: o.vx !== undefined ? o.vx : Math.cos(a) * v, vz: o.vz !== undefined ? o.vz : Math.sin(a) * v, vy: o.vy !== undefined ? o.vy : 4.5, t: 0, landed: false, seed: G.rng() * 10 };
  G.pickups.push(p); bus.emit('drop', { kind, x, z }); return p;
}
export const ORB = { life: 25, blink: 5, takeR: 1.6, minGap: 0.9 };
function updatePickups(dt) {
  const h = G.hero, W = G.world;
  for (let i = G.pickups.length - 1; i >= 0; i--) {
    const p = G.pickups[i]; p.t += dt;
    if (!p.landed) {
      p.vy -= 16 * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
      const r = W.resolveCircle(p.x, p.z, 0.2); p.x = r.x; p.z = r.z;
      const gy = W.heightAt(p.x, p.z) + 0.3; if (p.y < gy) { p.y = gy; if (p.vy < -2) { p.vy = -p.vy * 0.35; p.vx *= 0.5; p.vz *= 0.5; } else { p.landed = true; } }
    } else p.y = W.heightAt(p.x, p.z) + 0.35 + Math.sin(p.t * 3 + p.seed) * 0.06;
    // skill orbs stay 25 s and blink through the last 5 s (pickups.js skips drawing while p.hide)
    if (p.kind === 'skill') {
      p.left = Math.max(0, ORB.life - p.t); p.blink = p.left < ORB.blink; p.hide = p.blink && Math.floor(p.left * (p.left < 2 ? 10 : 5)) % 2 === 1;
      if (p.left <= 0) { bus.emit('orbExpire', { p }); fxGlow(p.x, p.y, p.z, 0.8, [1.2, 1.1, 1.0], 0.2); swapRemove(G.pickups, i); continue; }
    }
    if (!h || h.dead || p.t < 0.35) continue;
    const dx = h.x - p.x, dz = h.z - p.z, d = Math.hypot(dx, dz);
    p.magnet = p.kind === 'coin' && d < HERO.magnetR;
    if (p.magnet) { const k = Math.min(1, dt * 9); p.x += dx * k; p.z += dz * k; }
    if (d < HERO.pickupR && p.kind !== 'skill') { collect(p); swapRemove(G.pickups, i); }        // skill orbs: F (takeSkill)
  }
  // S2: landed pickups keep >= 0.9 u apart (coins on their way into the magnet excepted)
  const P = G.pickups, gap = ORB.minGap;
  for (let a = 0; a < P.length; a++) {
    const A = P[a]; if (!A.landed || A.magnet) continue;
    for (let b = a + 1; b < P.length; b++) {
      const B = P[b]; if (!B.landed || B.magnet) continue;
      const dx = B.x - A.x, dz = B.z - A.z, d2 = dx * dx + dz * dz; if (d2 >= gap * gap) continue;
      const d = Math.sqrt(d2), ux = d > 1e-4 ? dx / d : Math.cos(a + b * 2.4), uz = d > 1e-4 ? dz / d : Math.sin(a + b * 2.4), push = Math.min(0.08, (gap - d) * 0.5);
      A.x -= ux * push; A.z -= uz * push; B.x += ux * push; B.z += uz * push;
      const ra = W.resolveCircle(A.x, A.z, 0.2); A.x = ra.x; A.z = ra.z; const rb = W.resolveCircle(B.x, B.z, 0.2); B.x = rb.x; B.z = rb.z;
    }
  }
  updatePickPrompt();
}
/** The skill orb in reach (<= 1.6 u) and what taking it would do (FIFO): the HUD draws the prompt from this. */
function updatePickPrompt() {
  const h = G.hero; let best = null, bd = ORB.takeR * ORB.takeR;
  if (h && !h.dead && G.phase === 'play') for (const p of G.pickups) { if (p.kind !== 'skill' || p.t < 0.35) continue; const d2 = dist2(h.x, h.z, p.x, p.z); if (d2 < bd) { bd = d2; best = p; } }
  if (!best) { G.pickPrompt = null; return; }
  const id = best.skill, dup = G.slots.includes(id), full = G.slots.length >= 3, rep = !dup && full ? G.slots[0] : null;
  const pp = G.pickPrompt && G.pickPrompt.p === best ? G.pickPrompt : (G.pickPrompt = { p: best });
  pp.id = id; pp.name = (SKILLS[id] || {}).name || id; pp.dup = dup; pp.replacesId = rep; pp.replacesName = rep ? (SKILLS[rep] || {}).name || rep : null;
  pp.slot = dup ? G.slots.indexOf(id) : full ? 2 : G.slots.length; pp.left = best.left; pp.hide = !!best.hide; pp.x = best.x; pp.z = best.z;
}
/** F (keyboard) / Take (touch): take the skill orb in reach. Returns true when one was taken. */
export function takeSkill() {
  const pp = G.pickPrompt, h = G.hero; if (!pp || !h || h.dead || G.phase !== 'play') return false;
  const i = G.pickups.indexOf(pp.p); if (i < 0) { G.pickPrompt = null; return false; }
  const p = pp.p; swapRemove(G.pickups, i); G.pickPrompt = null;
  bus.emit('take', { id: p.skill, dup: pp.dup });
  collect(p); updatePickPrompt();
  return true;
}
function collect(p) {
  const h = G.hero;
  if (p.kind === 'coin') { G.coins++; sfx('coin', p.x, p.z, { detail: true }); fxGlow(p.x, p.y, p.z, 0.6, [1.6, 1.2, 0.5], 0.2); }
  else if (p.kind === 'potion') { h.hp = Math.min(h.maxHp, h.hp + 35); sfx('potion', p.x, p.z); fxGlow(h.x, h.y + 1, h.z, 1.4, [1.4, 0.4, 0.4], 0.35); }
  else if (p.kind === 'power') { G.power = Math.min(4, G.power + 1); sfx('power', p.x, p.z); fxRing(h.x, h.y, h.z, 0.3, 1.6, 0.35, [1.6, 0.6, 0.3]); if (G.power === 4) fxRing(h.x, h.y, h.z, 0.4, 3.2, 0.5, [1.8, 1.2, 0.5], { width: 0.2 }); }
  else if (p.kind === 'skill') { gainSkill(p.skill); sfx('skillPickup', p.x, p.z); fxRing(h.x, h.y, h.z, 0.3, 1.8, 0.4, SKILL_TINT[p.skill] || [1, 1, 1]); }
  bus.emit('pickup', { kind: p.kind, p });
}
// ============================================================================================ checkpoints, goal, camera
function updateCheckpoints() {
  const h = G.hero, W = G.world; if (!h || h.dead) return;
  for (const cp of W.checkpoints) {
    if (dist2(h.x, h.z, cp.x, cp.z) > 4.4 * 4.4) continue;              // generous: passing the shrine on the road lights it
    if (cp.i >= G.checkpoint || !cp.lit) {
      const fresh = !cp.lit || cp.i !== G.checkpoint;
      cp.lit = true; G.checkpoint = Math.max(G.checkpoint, cp.i); h.hp = h.maxHp;
      const src = W.lights.find((l) => l.kind === 'shrine' && l.cp === cp.i); if (src) src.intensity = 6;
      if (fresh) { bus.emit('checkpoint', { i: cp.i }); sfx('checkpoint', cp.x, cp.z); fxRing(cp.x, cp.y, cp.z, 0.4, 3, 0.6, [1.6, 1.1, 0.5]); }
    }
  }
}
function updateGoal() {
  const h = G.hero, g = G.world.goal; if (!h || h.dead || G.phase !== 'play') return;
  const needBoss = G.world.encounters.some((e) => e.boss) && G.bossRequired !== false;
  const dx = h.x - g.x, dz = h.z - g.z, along = dx * g.tx + dz * g.tz, across = Math.abs(-dx * g.tz + dz * g.tx);
  if (along > 0.2 && across < g.halfWidth) {
    if (needBoss && !G.bossDefeated) { if (!G.gateWarned) { G.gateWarned = true; bus.emit('gateLocked', {}); } return; }
    G.phase = 'win'; G.winTime = G.time - G.runStart;
    const res = { coins: G.coins, time: G.winTime, deaths: G.deaths };
    if (!G.flags.manual) { try { const best = JSON.parse(localStorage.getItem('sunsetPass.best') || 'null'); if (!best || res.coins > best.coins || (res.coins === best.coins && res.time < best.time)) localStorage.setItem('sunsetPass.best', JSON.stringify(res)); G.best = best; } catch (e) { /* storage blocked */ } }
    bus.emit('win', res); sfx('win', h.x, h.z);
  }
}
/** Camera: follow the hero with look-ahead toward the road ahead and toward the aim (real-time dt). */
const _rp = {};
export function updateCamera(rdt, snap = false) {
  const h = G.hero, W = G.world; if (!h) return;
  W.roadAtT(W.roadT(h.x, h.z) + 0.012, _rp);
  let ox = (_rp.x - h.x), oz = (_rp.z - h.z); const ol = Math.hypot(ox, oz); if (ol > 2.6) { ox *= 2.6 / ol; oz *= 2.6 / ol; }
  let ax = (h.aimX - h.x) * 0.16, az = (h.aimZ - h.z) * 0.16; const al = Math.hypot(ax, az); if (al > 2.2) { ax *= 2.2 / al; az *= 2.2 / al; }
  if (!INPUT.pointer) { ax = az = 0; }
  followTarget(h.x + ox + ax, h.y + 0.8, h.z + oz + az, rdt, snap);
}

// ============================================================================================ step
let deathTimer = 0;
/** HUD data per step: per-slot cooldowns (G.slotCd), held slots, the weave window. */
function updateSlotData(dt) {
  const h = G.hero, W = G.weave; if (!h || !W) return;
  W.t = W.skill ? Math.max(0, WEAVE.window - (G.time - W.lastT)) : 0; W.active = W.t > 0; W.flash = Math.max(0, W.flash - dt);
  const tm = h.action ? actionTiming(h) : null;
  for (let i = 0; i < 3; i++) {
    const c = G.slotCd[i] || (G.slotCd[i] = { id: null, cd: 0, cdMax: 0, busy: false });
    c.id = G.slots[i] || null; c.busy = !!(tm && h.actSlot === i && c.id === h.actId);
    c.cd = tm ? tm.left : (h.state === 'roll' ? Math.max(0, HERO.roll.dur - h.stateT) : 0); c.cdMax = tm ? tm.total : (h.state === 'roll' ? HERO.roll.dur : 0);
    G.slotHeld[i] = slotHeld(i);
  }
}

export function gameStep(dt, rdt) {
  updateHero(dt);
  updateSlotData(dt);
  updatePickups(dt);
  updateCheckpoints();
  updateGoal();
  if (G.phase === 'dead') { deathTimer += rdt; if (deathTimer > 2.2) { deathTimer = 0; respawn(); } }
}
export function initGame() {
  setDamageHooks(damageMonster, damageHero);
  G.pickPrompt = null; G.slotCd = []; G.slotHeld = [false, false, false];
  G.weave = { skill: null, lastT: -9, t: 0, active: false, flash: 0, count: 0, volleySkill: null, volleyUntil: -1 };
  if (G.params.noWeave === '1') G.flags.noWeave = true;
  initPickups();
}
export { respawn };
