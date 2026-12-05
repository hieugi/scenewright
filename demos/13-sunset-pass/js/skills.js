// Skills: the SKILLS registry, FIFO slots and every skill's logic (sword + wind slashes, bow, staff spells).
// scenewright-gameplay loop-input.md §4 (action buffer, cancel windows), scenewright-animation game-feel.md §2 (anticipation, snap, hold)
// and §6 (hit-stop graded by weight). Numbers from the brief §4; game.js re-exports everything here.
//
// SKILLS[id] = { id, name, weapon: 'sword'|'bow'|'staff', icon, castTime, dmg, range, element?,
//                use(hero, aim) → bool, update(hero, dt), cancel?(hero), rollFrom?(hero) → bool }
//   rollFrom: may a buffered roll cut this action now (cancel window)? Missing = always.
// Round 2: staff casts 0.7 s (fire, ice) / 0.5 s (whirlwind), walk 60 % while casting; power level 4 makes every attack
// radiate round the hero (8 wind slashes, 8 arrows, 6 spells, ×0.8 damage each). Aim per action comes from game.js
// (actionAim: cursor for a click, assisted facing for keys 1–3 and touch); chains through chainRequest.
// Hero fields written here: h.cast = { id, t, total, k } while a staff spell charges (HUD cast bar), else null;
//   h.drawK / h.released / h.releaseT (bow pose), h.castK (staff pose), h.swingT / h.combo (sword pose).
// Bus: skillGained {id, slots}, skillLost {id, slots}, cast {id, phase: 'start'|'release'|'cancel'}, swing {combo}.
import { G, bus, clamp, sat, angDiff, PI, TAU } from './state.js';
import { INPUT, actionAim, nextAim, chainRequest, damageMonster, hitStop, endAction, cancelAction } from './game.js';
import { addTrauma } from './render.js';
import { RIGOUT, rigHero } from './actors.js';
import { fxSparks, fxDust, fxGlow, fxTrail, fxRing, addLightSource, removeLightSource } from './fx.js';
import { spawnProjectile } from './projectiles.js';
import { sfx } from './audio.js';

export const SWORD = { dmg: 30, finisher: 40, arcDeg: 150, reach: 1.9, vReach: 1.8, dur: 0.36, hitAt: 0.34, chainFrom: 0.94, comboRest: 0.6, rollFrom: 0.5, slash: { dmg: 10, speed: 15, range: 5, fan: 0.16, r: 0.5 }, ring: 8 };
export const BOW = { dmg: 14, speed: 24, dropAfter: 11, gravity: 20, dropDrag: 2.2, draw: 0.07, dur: 0.46, chainFrom: 0.4, y: 1.15, r: 0.12, ring: 8 };
export const STAFF = { castTime: 0.6, range: 26, walk: 0.6, y: 1.15, ring: 6, recoil: 0.2 };
export const SPELLS = {
  // effects on monsters (never bosses, none stacking; game.js BURN / SLOW / PUSH): fire burns 2 s (2 ticks of 3), ice
  // slows 45 % for 2.5 s, whirlwind pushes 1.25 u once per whirlwind (user notes 2026-11-27)
  fire: { name: 'Fire ball', cast: 0.6, dmg: 10, speed: 16, r: 0.32, color: [2.4, 0.95, 0.22], light: 0xff8a30, splash: { r: 2.0, dmg: 8 } },
  ice: { name: 'Ice ball', cast: 0.6, dmg: 10, speed: 18, r: 0.3, color: [0.7, 1.55, 2.3], light: 0x90d8ff },
  wind: { name: 'Whirlwind', cast: 0.45, dmg: 8, speed: 8, r: 0.6, color: [0.85, 1.55, 0.95], pierce: true, tick: 0.35, ticks: 3 },
};

// ============================================================================================ power
// Stacks 1–3 as round 1 (bow and staff: three side by side, +25 % per stack after the first; sword: N wind slashes);
// level 4 = the level-3 forward attack (three in a row at +50 %, or three wind slashes) PLUS a ring of 5 more round the
// hero at ×0.8 of that, so single-target damage at 4 is at least that of 3 (balance pass 2).
export const POWER = { max: 4, ringK: 0.8, ringN: 5 };
const powerMultOf = (n) => (n <= 1 ? 1 : 1 + 0.25 * (Math.min(3, n) - 1));
export const powerMult = () => powerMultOf(G.power);
/** Parallel offsets for "three side by side" when powered (bow and staff, levels 1–3). */
export function sideBySide(n) { return n > 0 ? [-0.45, 0, 0.45] : [0]; }
/** Volley layout from the aim yaw: level 4 → n directions in a ring (the first on the aim), else side-by-side offsets
 * along the aim. → [{ dx, dz, o }] (o = sideways offset). */
export function volley(yaw) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw), out = sideBySide(G.power).map((o) => ({ dx, dz, o, k: 1 }));
  if (G.power >= POWER.max) for (let i = 1; i <= POWER.ringN; i++) { const a = yaw + i / (POWER.ringN + 1) * TAU; out.push({ dx: Math.sin(a), dz: Math.cos(a), o: 0, k: POWER.ringK, ring: true }); }
  return out;
}

const aimYaw = (h, aim) => { const dx = aim.x - h.x, dz = aim.z - h.z; return Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : h.yaw; };
const turnToward = (yaw, target, rate, dt) => { const d = angDiff(yaw, target); return yaw + clamp(d, -rate * dt, rate * dt); };

// ============================================================================================ sword
// Combo A-B-C (balance pass 2): 30, 30, finisher 40 with more knock-back, 0.36 s each, then a 0.6 s recovery before
// the next combo (a press in it is kept). ~100 damage per 1.68 s ≈ 60 per second in reach. h.combo stays 0/1 for the
// pose (C swings from the A side again); h.comboN = 0, 1, 2 and h.finisher mark the third cut.
function startSwing(h, aim) {
  const was = h.state === 'swing';
  h.swingFrom = was ? (h.combo ? 1.35 : -1.35) : 0;
  h.comboN = was ? ((h.comboN || 0) + 1) % 3 : 0; h.combo = h.comboN % 2; h.finisher = h.comboN === 2;
  h.state = 'swing'; h.stateT = 0; h.swingT = 0; h.hitDone = false; h.action = SKILLS.sword; h.queued = false;
  h.yaw = aimYaw(h, aim);
  G.stats.swings++; bus.emit('swing', { combo: h.combo }); sfx('swing', h.x, h.z, { pitch: h.combo ? 1.08 : 1 });
}
function swordUpdate(h, dt) {
  h.swingT = sat(h.stateT / SWORD.dur);
  const u = h.swingT, fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
  if (u > 0.22 && u < 0.5) { h.vx += fx * 54 * dt; h.vz += fz * 54 * dt; }                       // lunge ~0.25 u into the strike
  // trail (M6): a white-yellow crescent wider than the blade (from a third of the blade to 1.6× its reach, ~40–60 px
  // across at play zoom), only through the snap; it fades by itself in a few frames after
  if (u > 0.2 && u < 0.56) {
    rigHero(h);
    const g = RIGOUT.grip, tp = RIGOUT.tip, dx = tp.x - g.x, dy = tp.y - g.y, dz = tp.z - g.z;
    fxTrail('heroSword', G.power ? [1.6, 1.9, 2.3] : [2.1, 1.95, 1.45]).push(g.x + dx * 0.35, g.y + dy * 0.35, g.z + dz * 0.35, g.x + dx * 1.6, g.y + dy * 1.6, g.z + dz * 1.6);
  }
  if (!h.hitDone && u >= SWORD.hitAt) { h.hitDone = true; swordHit(h); }
  if (!h.queued && chainRequest(h, false)) h.queued = true;                 // a fresh press during the swing is kept
  // chain: a buffered press, or the button still held at the chain point (hold = repeat); a click is one swing.
  // A → B chains at the end of the swing (~0.3 s apart); after B the pair ends on a held pose (comboRest) before the
  // next A (game-feel §2: hold the end pose), so holding the button gives two quick cuts and a beat, not a buzz saw.
  const rest = h.comboN === 2 ? SWORD.comboRest : 0, chainAt = SWORD.dur * SWORD.chainFrom + rest;
  if (h.stateT >= chainAt && !INPUT.buf.peek('roll', G.time) && G.slots[h.actSlot] === 'sword' && (h.queued || chainRequest(h, true))) { startSwing(h, nextAim(h)); return; }
  if (h.stateT >= SWORD.dur + rest) endAction(h);
}
function swordHit(h) {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), half = SWORD.arcDeg / 2 * PI / 180;
  let hits = 0, kills = 0, bigKill = false;
  for (const m of G.monsters) {
    if (m.dead) continue;
    const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz);
    if (d > SWORD.reach + (m.r || 0.5)) continue;
    if ((m.y + (m.fly || 0)) - h.y > SWORD.vReach) { if (d < SWORD.reach + 1) bus.emit('traitTip', { key: 'hover' }); continue; }   // hovering bats are out of reach; diving or stunned ones are not
    const ang = Math.abs(angDiff(h.yaw, Math.atan2(dx, dz)));
    if (ang > half && d > (m.r || 0.5) + 0.3) continue;
    const l = d || 1, dealt = damageMonster(m, h.finisher ? SWORD.finisher : SWORD.dmg, { from: h, knock: h.finisher ? 8 : 4.5, dirX: dx / l, dirZ: dz / l, kind: 'sword' });
    if (dealt > 0) {
      hits++; if (m.dead) { kills++; if (m.big || m.boss || (m.maxHp || 0) >= 80) bigKill = true; }
      fxSparks(m.x - dx / l * (m.r || 0.4), h.y + 1.0, m.z - dz / l * (m.r || 0.4), 9, [1.8, 1.5, 1.0], { dx: dx / l, dz: dz / l });
    }
  }
  // hit-stop graded by weight (game-feel §6): one hit light, a kill or a crowd heavy, a big kill or a double kill finisher
  if (hits) {
    const w = bigKill || kills >= 2 ? 'finisher' : (kills || hits >= 3 || h.finisher ? 'heavy' : 'light');
    hitStop(w); addTrauma(w === 'finisher' ? 0.55 : w === 'heavy' ? 0.42 : 0.28); sfx('swingHit', h.x, h.z, { gain: w === 'light' ? 0.8 : 1 });
  }
  // power: N wind slashes (N = stacks) in a narrow fan, reach between melee and the bow; they pierce.
  // Level 4: the level-3 fan of 3 forward PLUS a ring of 5 more round the hero at ×0.8.
  const ringP = G.power >= POWER.max, n = Math.min(3, G.power), list = [];
  for (let i = 0; i < n; i++) list.push({ a: h.yaw + (n === 1 ? 0 : (i / (n - 1) - 0.5) * SWORD.slash.fan * (n - 1)), k: 1, delay: i * 0.03 });
  if (ringP) for (let i = 1; i <= POWER.ringN; i++) list.push({ a: h.yaw + i / (POWER.ringN + 1) * TAU, k: POWER.ringK, delay: 0, ring: true });
  for (const q of list) {
    const sx = Math.sin(q.a), sz = Math.cos(q.a);
    spawnProjectile({ kind: 'slash', owner: 'hero', skill: 'sword', x: h.x + sx * 0.6, y: h.y + 1.0, z: h.z + sz * 0.6, fromX: h.x, fromZ: h.z, dirX: sx, dirZ: sz, speed: SWORD.slash.speed, range: SWORD.slash.range, dmg: SWORD.slash.dmg * q.k, r: SWORD.slash.r, pierce: true, knock: 2.5, life: 0.6, mirror: h.combo, delay: q.delay, ring: !!q.ring });
  }
  if (ringP) fxRing(h.x, h.y + 0.9, h.z, 0.5, 3.0, 0.22, [1.2, 1.4, 1.9], { width: 0.14 });
  if (n) sfx('windSlash', h.x, h.z, { pitch: ringP ? 0.85 : 1 + 0.06 * n });
}

// ============================================================================================ bow
function bowUse(h, aim) {
  h.state = 'bow'; h.stateT = 0; h.drawK = 0; h.released = false; h.releaseT = 0; h.yaw = aimYaw(h, aim); h.action = SKILLS.bow;
  sfx('bowDraw', h.x, h.z, { detail: true });
  return true;
}
function bowUpdate(h, dt) {
  if (!h.released) h.yaw = turnToward(h.yaw, aimYaw(h, actionAim(h)), 16, dt);
  h.drawK = sat(h.stateT / BOW.draw);
  if (!h.released && h.stateT >= BOW.draw) {
    h.released = true; h.releaseT = 0;
    const d = { x: Math.sin(h.yaw), z: Math.cos(h.yaw) }, m = powerMult(), ringP = G.power >= POWER.max;
    let ri = 0;
    for (const v of volley(h.yaw)) {
      const nx = -v.dz, nz = v.dx, o = v.o, rr = v.ring ? 0.6 : 0.55;        // ring arrows leave from a 0.6 u circle at the chest, staggered
      spawnProjectile({ kind: 'arrow', owner: 'hero', skill: 'bow', x: h.x + v.dx * rr + nx * o, y: h.y + BOW.y + (v.ring ? 0.1 : 0), z: h.z + v.dz * rr + nz * o, delay: v.ring ? 0.02 * ++ri : 0, fromX: h.x + nx * o * 0.3, fromZ: h.z + nz * o * 0.3,
        dirX: v.dx, dirZ: v.dz, speed: BOW.speed, dropAfter: BOW.dropAfter, gravity: BOW.gravity, dropDrag: BOW.dropDrag, dmg: BOW.dmg * m * v.k, r: BOW.r, range: 60, life: 4, knock: 2, stickTime: ringP ? 1.2 : 4, ring: !!v.ring });
    }
    if (ringP) fxRing(h.x, h.y + BOW.y, h.z, 0.4, 2.4, 0.2, [1.6, 1.5, 1.0], { width: 0.12 });
    sfx('arrowShoot', h.x, h.z, { pitch: G.power ? 0.92 : 1 }); bus.emit('bowRelease', { power: G.power, ring: ringP });
    fxGlow(h.x + d.x * 0.7, h.y + BOW.y, h.z + d.z * 0.7, 0.9, [1.9, 1.75, 1.3], 0.07);          // release flash
    fxSparks(h.x + d.x * 0.7, h.y + BOW.y, h.z + d.z * 0.7, 3, [1.8, 1.6, 1.1], { speed: 3, size: 0.1, dx: d.x, dz: d.z });
    h.vx -= d.x * 1.2; h.vz -= d.z * 1.2;                                   // tiny recoil, sells the release
  }
  if (h.released) h.releaseT += dt;
  // buffered press during the recovery chains the next shot (action buffer, loop-input §4)
  if (h.released && h.stateT >= BOW.chainFrom && G.slots[h.actSlot] === 'bow' && chainRequest(h, true)) { bowUse(h, nextAim(h)); return; }
  if (h.stateT >= BOW.dur) endAction(h);
}

// ============================================================================================ staff spells
function castSkill(id) {
  const S = SPELLS[id];
  return {
    id, name: S.name, weapon: 'staff', icon: id, castTime: S.cast, dmg: S.dmg, range: STAFF.range, element: id,
    use(h, aim) {
      h.state = 'cast'; h.stateT = 0; h.castK = 0; h.castRel = false; h.castRelT = 0; h.action = this; h.yaw = aimYaw(h, aim);
      h.cast = { id, t: 0, total: S.cast, k: 0 };
      h.castLight = addLightSource({ x: h.x, y: h.y + 1.5, z: h.z, color: S.light || 0xc0ffd0, intensity: 0, range: 5, flicker: 1 });
      h.castBeat = 0;
      bus.emit('cast', { id, phase: 'start' }); sfx('castStart', h.x, h.z, { element: id });
      return true;
    },
    update(h, dt) {
      // after the release: 0.2 s snap + recoil pose (M5), still in 'cast' so the pose owns it; a roll cuts it
      if (h.castRel) { h.castRelT += dt; if (h.castRelT >= STAFF.recoil) { h.castRel = false; endAction(h); } return; }
      // releasing the button early does nothing: the cast is a commitment, only a roll, a hit or a slot change stops it
      const k = h.castK = sat(h.stateT / S.cast);
      if (h.cast) { h.cast.t = Math.min(h.stateT, S.cast); h.cast.k = k; }
      h.yaw = turnToward(h.yaw, aimYaw(h, actionAim(h)), 10, dt);
      const tip = RIGOUT.tip;
      if (h.castLight) { h.castLight.x = tip.x; h.castLight.y = tip.y; h.castLight.z = tip.z; h.castLight.intensity = 1 + 5 * k * k; }
      // charge: motes spiral into the orb, a ring on the ground closes in on every beat, the beats speed up
      if (Math.random() < 0.35 + 0.5 * k) {
        const a = Math.random() * 6.283, r = 0.9 - 0.4 * k;
        fxGlow(tip.x + Math.cos(a) * r, tip.y + (Math.random() - 0.3) * 0.5, tip.z + Math.sin(a) * r, 0.12 + 0.1 * k, S.color, 0.22, { vx: -Math.cos(a) * r * 4, vz: -Math.sin(a) * r * 4, size1: 0.02 });
      }
      const beatEvery = (0.5 - 0.3 * k) * S.cast / 2 + 0.05; h.castBeat = (h.castBeat || 0) + dt;
      if (h.castBeat >= beatEvery) {
        h.castBeat = 0;
        fxRing(h.x, h.y, h.z, 1.5 - 0.3 * k, 0.45, 0.32, S.color.map((c) => c * (0.5 + 0.5 * k)), { width: 0.1 + 0.06 * k });
        sfx('castCharge', h.x, h.z, { pitch: 0.8 + 0.7 * k, gain: 0.4 + 0.4 * k, detail: true });
      }
      if (h.stateT >= S.cast) {
        const d = { x: Math.sin(h.yaw), z: Math.cos(h.yaw) }, m = powerMult(), ringP = G.power >= POWER.max;
        for (const v of volley(h.yaw)) {
          const nx = -v.dz, nz = v.dx, o = v.o, lit = !v.ring;                                    // ring spells carry no light (light pool)
          spawnProjectile({ kind: id, owner: 'hero', skill: id, x: h.x + v.dx * 0.75 + nx * o, y: h.y + STAFF.y, z: h.z + v.dz * 0.75 + nz * o, fromX: h.x + nx * o * 0.3, fromZ: h.z + nz * o * 0.3,
            dirX: v.dx, dirZ: v.dz, speed: S.speed, dmg: S.dmg * m * v.k, r: S.r, range: STAFF.range, life: STAFF.range / S.speed + 0.3, element: id, pierce: !!S.pierce,
            knock: id === 'wind' ? 3 : 1.5, color: S.color, light: S.light && lit ? { color: S.light, intensity: id === 'fire' ? 5 : 3, range: id === 'fire' ? 6 : 4.5 } : null,
            splash: S.splash ? { r: S.splash.r, dmg: S.splash.dmg * m * v.k } : null, tick: S.tick || 0, ticks: S.ticks || 1, ring: !!v.ring });
        }
        fxRing(h.x, h.y, h.z, 0.4, ringP ? 3.4 : 2.2, 0.3, S.color);
        // muzzle flash at the hand the orb leaves from (M1): white flash, coloured burst, a few sparks forward
        const mx = h.x + d.x * 0.75, mz = h.z + d.z * 0.75, my = h.y + STAFF.y;
        fxGlow(mx, my, mz, 1.5, [2.4, 2.3, 2.0], 0.08); fxGlow(mx, my, mz, 2.4, S.color, 0.16);
        fxSparks(mx, my, mz, 7, S.color, { speed: 4, size: 0.14, dx: d.x, dz: d.z });
        h.vx -= d.x * 3.2; h.vz -= d.z * 3.2; addTrauma(0.2);                      // recoil step
        bus.emit('cast', { id, phase: 'release' }); sfx('castRelease', h.x, h.z, { element: id });
        clearCast(h); h.castRel = true; h.castRelT = 0;
      }
    },
    cancel(h) {
      if (!h.cast) return;
      const tip = RIGOUT.tip;
      fxSparks(tip.x, tip.y, tip.z, 6, S.color.map((c) => c * 0.6), { speed: 2 });
      bus.emit('cast', { id, phase: 'cancel' }); sfx('castCancel', h.x, h.z, { element: id });
      clearCast(h);
    },
  };
}
function clearCast(h) { h.cast = null; h.castK = 0; if (h.castLight) { removeLightSource(h.castLight); h.castLight = null; } }

// ============================================================================================ registry
export const SKILLS = {
  sword: {
    id: 'sword', name: 'Sword', weapon: 'sword', icon: 'sword', castTime: 0, dmg: SWORD.dmg, range: SWORD.reach,
    use(h, aim) { startSwing(h, aim); return true; },
    update: swordUpdate,
    rollFrom: (h) => (h.swingT || 0) >= SWORD.rollFrom,          // a buffered roll cuts the recovery, never the strike
  },
  bow: {
    id: 'bow', name: 'Bow', weapon: 'bow', icon: 'bow', castTime: 0, dmg: BOW.dmg, range: BOW.dropAfter,
    use: bowUse, update: bowUpdate,
    rollFrom: (h) => !!h.released,
  },
  fire: castSkill('fire'),
  ice: castSkill('ice'),
  wind: castSkill('wind'),
};
export const SKILL_IDS = Object.keys(SKILLS);
export const activeSkill = () => SKILLS[G.slots[G.activeSlot]] || SKILLS.sword;

/** May a buffered roll start now? (cancel windows; a staff cast is always cancellable by a roll) */
export function actionAllowsRoll(h) {
  if (!h.action || h.state === 'idle' || h.state === 'run') return true;
  const f = h.action.rollFrom; return f ? f(h) : true;
}
/** Per-step upkeep (game.js updateHero): clean up a cast that ended without its own cancel (death, respawn). */
export function skillsTick(h) {
  if (h.cast && h.state !== 'cast') clearCast(h);
}

// ============================================================================================ FIFO slots
/** Brief §4: max 3 slots, FIFO. Duplicate → +3 coins, no reorder. Active slot keeps its skill; if it left, the new one is active. */
export function gainSkill(id) {
  if (!SKILLS[id]) { console.warn(`gainSkill: unknown skill "${id}" (add it to SKILLS in js/skills.js)`); return false; }
  if (G.slots.includes(id)) { G.coins += 3; bus.emit('pickup', { kind: 'dupSkill', skill: id }); return false; }
  const activeId = G.slots[G.activeSlot];
  G.slots.push(id);
  let lost = null; if (G.slots.length > 3) lost = G.slots.shift();                                              // the oldest leaves
  G.activeSlot = G.slots.includes(activeId) ? G.slots.indexOf(activeId) : G.slots.indexOf(id);
  if (lost) { bus.emit('skillLost', { id: lost, slots: G.slots.slice() }); if (G.hero && G.hero.action && G.hero.action.id === lost) cancelAction(G.hero); }
  if (G.hero && G.hero.actSlot >= 0) G.hero.actSlot = G.slots.indexOf(G.hero.actId);              // FIFO shifted the slots
  bus.emit('skillGained', { id, slots: G.slots.slice() });
  syncWeapon();
  return true;
}
export function selectSlot(i) {
  if (i < 0 || i >= G.slots.length || i === G.activeSlot) return;
  if (G.hero && G.hero.action && G.hero.state === 'cast' && G.hero.actMode === 'mouse') cancelAction(G.hero);   // a click cast follows the active slot; a key cast does not
  G.activeSlot = i; syncWeapon(); sfx('uiSelect', 0, 0);
}
export function cycleSlot(d) { if (G.slots.length > 1) selectSlot(((G.activeSlot + d) % G.slots.length + G.slots.length) % G.slots.length); }
export function syncWeapon(quiet = false) {
  const h = G.hero; if (!h) return;
  if (h.action && h.actSlot >= 0) return;                                  // an action draws its own slot's weapon
  const w = activeSkill().weapon; if (!quiet && h.weapon !== w && h.state !== 'roll') fxDust(h.x, h.y + 0.9, h.z, 2, { size: 0.15, a: 0.3 }); h.weapon = w; h.element = activeSkill().element || null;
}
/** Time left in the running action and its length (HUD slot cooldowns, G.slotCd). */
export function actionTiming(h) {
  if (h.state === 'swing') { const total = SWORD.dur + (h.comboN === 2 ? SWORD.comboRest : 0); return { left: Math.max(0, total - h.stateT), total }; }
  if (h.state === 'bow') return { left: Math.max(0, BOW.dur - h.stateT), total: BOW.dur };
  if (h.state === 'cast') { const S = SPELLS[h.actId] || SPELLS[h.action && h.action.id] || { cast: STAFF.castTime }, total = S.cast + STAFF.recoil; return { left: h.castRel ? Math.max(0, STAFF.recoil - h.castRelT) : Math.max(0, S.cast - h.stateT) + STAFF.recoil, total }; }
  return null;
}
