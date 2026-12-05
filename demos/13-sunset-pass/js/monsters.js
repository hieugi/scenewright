// Monsters: defs, senses, turn-taking AI, per-encounter spawning with appear animations, enemy projectiles, the stone
// golem boss, first-sighting tips. Kits and posers live in kits-monsters.js; the drop table in drops.js.
//   scenewright-gameplay creatures-ai.md §3 (attack tokens: 2 melee + 2 ranged at once, telegraphs 0.35–1.2 s, surround slots),
//   §4 (hearing from any side, sight only in the facing cone, line of sight marched with world.segmentBlocked only when
//   hearing or the cone passed; a "!" for 0.5 s before acting; idle wander inside a circle round the spawn point;
//   inflate and reverse-ring telegraphs), feedback.md §7–8 (hit flash, knock-back, first-sighting tips),
//   scenewright-animation game-feel.md §2 (anticipation short, action fast, hold the end pose).
//
// Exports: TOKENS, MONSTERS, spawnMonster, spawnEncounter, updateMonsters, drawMonsters, resetMonstersOnRespawn,
//          monsterCounts() (for __check().gameplay.monsters), threatHint(hero) (dodge advice for reels), MSTATS.
// Bus events emitted: encounter {e, monsters}, tip {text, kind}, bossPhase {phase: 'intro'|1|2|'dead', name},
//          bossSummon {n}, alert {m}.
// Monster fields read by other modules: kind, x, y, z, fly (hover height), r, h, hp, maxHp, dead, aware, boss, flash.
import { G, bus, clamp, lerp, damp, angDiff, dist2, swapRemove, PI, TAU, HPI, sat, smooth, easeOut } from './state.js';
import { createAttackTokens, surroundSlots } from './lib/game-core.js';
import { damageHero, killMonster, hitStop, statusTick } from './game.js';
import { poseMonster, hasPoser, xf, MS, addDebris } from './actors.js';
import { fxDust, fxRing, fxSparks, fxGlow, fxLight } from './fx.js';
import { addTrauma } from './render.js';
import { PKINDS, spawnProjectile } from './projectiles.js';
import { sfx } from './audio.js';
import { initMonsterKits, MK, MCOL, drawAlert, drawLine, drawRing } from './kits-monsters.js';
import { markDisc } from './pickups.js';
import './drops.js';

export const TOKENS = createAttackTokens({ limits: { melee: 2, ranged: 2 }, cooldown: { melee: [0.3, 0.8], ranged: [0.8, 1.8] }, rng: () => G.rng() });
let nextId = 1, READY = false, FREEZE = false;
export const MSTATS = {
  spawned: {}, killed: {}, alerts: 0, attacks: 0, untelegraphed: 0, maxMelee: 0, maxRanged: 0, shockwaves: 0, ringHits: 0, ringDodged: 0,
  boulders: 0, blocked: {}, tips: [], bossPhases: [],
};
const SHOCK = [];                 // live shockwave rings {x, y, z, R, speed, max, band, hit, dodged, t}
// First-sighting tips name the weakness (round 2, brief §4 weakness table in game.js WEAK); `weak` / `resist` list the
// skill ids for the HUD (icons, colours).
const TIPS = {
  slime: { text: 'Slimes hop and split. Weak to fire; arrows sink in.', weak: ['fire'], resist: ['bow'] },
  goblin: { text: 'Goblins rush you: roll when the club goes up. Weak to the bow.', weak: ['bow'], resist: [] },
  archer: { text: 'Archers aim first (red line): take cover. They back off fast. Weak to the sword; arrows do little.', weak: ['sword'], resist: ['bow'] },
  imp: { text: 'Imps throw slow fire orbs. Ember skin: a blade burns you. Weak to ice; fire barely hurts them.', weak: ['ice'], resist: ['fire'] },
  bat: { text: 'Bats hover above your blade: strike as they dive. Weak to whirlwind and arrows.', weak: ['wind', 'bow'], resist: ['sword'] },
  wisp: { text: 'Wisps fire three orbs in a fan. A blade charges them: step away from the spark. Weak to whirlwind and ice.', weak: ['wind', 'ice'], resist: ['bow'] },
  golem: { text: 'Stone skin: strike after a slam or a throw. Ice cracks it. Roll through the rings.', weak: ['ice'], resist: ['wind', 'bow'] },
  warden: { text: 'Moss Warden: its thorn pods leave brambles. Step out or roll through. Strike after a slam or a throw; ice cracks the bark.', weak: ['ice'], resist: ['wind', 'bow'] },
};
// Melee-risk traits (balance pass 2); a trait tip carries `trait` so the HUD shows it once per trait, the first time.
const TRAITS = {
  ember: { kind: 'imp', text: 'Ember skin: striking an imp with the sword burns you. Use ice or arrows.', weak: ['ice'], resist: ['fire'] },
  static: { kind: 'wisp', text: 'Static: a struck wisp discharges in 2 u after a moment. Roll or step away.', weak: ['wind', 'ice'], resist: ['bow'] },
  hover: { kind: 'bat', text: 'Bats hover out of sword reach. Hit them with arrows or a whirlwind, or as they dive.', weak: ['wind', 'bow'], resist: ['sword'] },
};
export const WISP_STATIC = { charge: 0.45, r: 2, dmg: 8 };
const traitSeen = new Set();
bus.on('traitTip', (e) => traitTip(e && e.key));
export function traitTip(key) {
  if (traitSeen.has(key) || !TRAITS[key]) return; traitSeen.add(key); const t = TRAITS[key];
  bus.emit('tip', { kind: t.kind, trait: key, text: t.text, weak: t.weak, resist: t.resist });
}
// senses per kind (world units; hero is 1.7 u tall): hear from any side, see within the facing cone
const SENSE = { near: { hear: 3.2, sight: 13, cone: 1.05 }, far: { hear: 3.6, sight: 15, cone: 1.2 } };

function ensureInit() { if (READY) return; READY = true; initMonsterKits(); }
const rnd = () => G.rng();
const hero = () => G.hero;
const heroOk = () => { const h = G.hero; return h && !h.dead && G.phase === 'play'; };
function setSt(m, st) { m.st = st; m.stT = 0; }
function faceTo(m, x, z, rate, dt) { const t = Math.atan2(x - m.x, z - m.z); m.yaw += clamp(angDiff(m.yaw, t), -rate * dt, rate * dt); }
function heroDist(m) { const h = G.hero; return Math.hypot(h.x - m.x, h.z - m.z); }
/** Move toward (tx, tz): ground units route round obstacles with world.waypoint; fliers go straight. */
function steerTo(m, tx, tz, speed, dt, o = {}) {
  let x = tx, z = tz;
  if (!m.def.fly) { const wp = G.world.waypoint(m.x, m.z, tx, tz, m.r, m.wp || (m.wp = {})); x = wp.x; z = wp.z; }
  const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz), slow = m.slowT > 0 ? 1 - m.slowK : 1;
  const v = d > 0.04 ? speed * slow * Math.min(1, d / (o.arrive || 0.6)) : 0;
  const tvx = d > 0.04 ? dx / d * v : 0, tvz = d > 0.04 ? dz / d * v : 0, a = o.accel || 12;
  m.vx = damp(m.vx, tvx, a, dt); m.vz = damp(m.vz, tvz, a, dt);
  if (!o.noFace && v > 0.3) faceTo(m, m.x + m.vx, m.z + m.vz, o.turn || 10, dt);
  return d;
}
function brake(m, dt, k = 12) { m.vx = damp(m.vx, 0, k, dt); m.vz = damp(m.vz, 0, k, dt); }
/** Line of sight from a monster to the hero at a given height above the monster's ground. */
const losHero = (m, y) => G.world.lineOfSight(m.x, m.z, G.hero.x, G.hero.z, m.y + y);
function telegraphDone(m, lead) { MSTATS.attacks++; if (lead < 0.3) MSTATS.untelegraphed++; }
function wander(m, dt) {
  // creatures-ai §4: inside a circle round the spawn point, next point on the far side of the circle
  m.wanderT = (m.wanderT || 0) - dt;
  if (m.wanderT <= 0) {
    const ox = m.x - m.home.x, oz = m.z - m.home.z, a = Math.atan2(ox, oz) + PI + (rnd() - 0.5) * 1.6, r = 0.6 + rnd() * 1.2;
    m.wx = m.home.x + Math.sin(a) * r; m.wz = m.home.z + Math.cos(a) * r; m.wanderT = 1.6 + rnd() * 2.2;
  }
  if (m.def.fly) steerTo(m, m.wx, m.wz, 1.2, dt, { accel: 3 }); else if (m.wanderT > 1.0) steerTo(m, m.wx, m.wz, 0.9, dt, { turn: 4 }); else brake(m, dt);
}
function sense(m, dt) {
  if (m.aware || m.st === 'alert') return;
  if (m.pendingAlert > 0) { m.pendingAlert -= dt; if (m.pendingAlert <= 0) alertMonster(m, false); return; }
  m.senseT = (m.senseT || 0) - dt; if (m.senseT > 0) return; m.senseT = 0.1 + rnd() * 0.08;
  if (!heroOk()) return;
  const h = G.hero, S = m.def.sense || SENSE.near, dx = h.x - m.x, dz = h.z - m.z, d = Math.hypot(dx, dz);
  if (d < S.hear) { alertMonster(m, true); return; }                                       // hearing: any side, no sight needed
  if (d > S.sight || Math.abs(angDiff(m.yaw, Math.atan2(dx, dz))) > S.cone) return;        // sight: facing cone only
  if (!losHero(m, (m.fly || 0) + m.h * 0.8)) return;                                       // marched line of sight (cheapest last)
  alertMonster(m, true);
}
function alertMonster(m, spread) {
  if (m.aware || m.st === 'alert' || m.dead || m.st === 'appear') return;
  setSt(m, 'alert'); MSTATS.alerts++; m.alertK = 0;
  sfx('alert', m.x, m.z, { detail: true, pitch: 0.9 + rnd() * 0.3 });
  bus.emit('alert', { m });
  if (spread) for (const o of G.monsters) if (o !== m && !o.aware && o.st !== 'alert' && o.enc === m.enc && !o.boss && dist2(o.x, o.z, m.x, m.z) < 100) o.pendingAlert = o.pendingAlert > 0 ? o.pendingAlert : 0.12 + rnd() * 0.3;
}
function becomeAware(m) { m.aware = true; setSt(m, 'engage'); }
function releaseTokens(m) { TOKENS.drop(m.id, G.time); m.token = null; }
function wantToken(m, kind) { if (m.token === kind) return true; if (TOKENS.request(kind, m.id, G.time)) { m.token = kind; return true; } return false; }
function endAttack(m) { if (m.token) TOKENS.release(m.token, m.id, G.time); m.token = null; setSt(m, 'engage'); }

// ============================================================================================ tips (first sighting)
const tipQ = []; let tipCd = 0;
function queueTip(kind) {
  if (!TIPS[kind] || MSTATS.tips.includes(kind)) return;
  MSTATS.tips.push(kind); tipQ.push({ kind, text: TIPS[kind].text, weak: TIPS[kind].weak, resist: TIPS[kind].resist });
}
function updateTips(dt) { tipCd -= dt; if (tipCd <= 0 && tipQ.length) { const t = tipQ.shift(); bus.emit('tip', t); tipCd = 3.2; } }

// ============================================================================================ enemy projectiles
PKINDS.enemyArrow = { visual: 'arrow', stick: true };
PKINDS.impOrb = { visual: 'orb', color: [2.6, 0.95, 0.25] };
PKINDS.wispOrb = { visual: 'orb', color: [0.55, 1.5, 2.3] };
PKINDS.golemBoulder = { visual: 'boulder', color: [1.0, 0.9, 0.8] };          // drawn here (drawMonsters)
bus.on('block', (e) => { if (e.p && e.p.owner === 'enemy') MSTATS.blocked[e.p.kind] = (MSTATS.blocked[e.p.kind] || 0) + 1; });

function shootArrow(m, ax, ay, az) {
  const y = m.y + 1.25, x = m.x + Math.sin(m.yaw) * 0.4, z = m.z + Math.cos(m.yaw) * 0.4, dx = ax - x, dz = az - z, l = Math.hypot(dx, dz) || 1;
  spawnProjectile({ kind: 'enemyArrow', owner: 'enemy', x, y, z, dirX: dx / l, dirZ: dz / l, speed: 17, vy: (ay - y) / l * 17, dmg: 9, r: 0.12, range: 22, dropAfter: 15, knock: 3, tint: [0.55, 0.45, 0.6], life: 3 });
  sfx('archerShoot', m.x, m.z);
}
function throwImpOrb(m) {
  const h = G.hero, x = m.x + Math.sin(m.yaw) * 0.3, z = m.z + Math.cos(m.yaw) * 0.3, y = m.y + 1.05, dx = h.x - x, dz = h.z - z, l = Math.hypot(dx, dz) || 1;
  spawnProjectile({
    kind: 'impOrb', owner: 'enemy', x, y, z, dirX: dx / l, dirZ: dz / l, speed: 5.6, vy: (h.y + 1.0 - y) / l * 5.6, dmg: 14, r: 0.32, range: 28, life: 6, element: 'fire', knock: 4,
    size: 0.55, trail: 1.25, color: PKINDS.impOrb.color, light: { color: 0xff7a30, intensity: 4, range: 5 },
    update(p, dt) {                                                       // gentle homing for the first second, embers
      const hh = G.hero;
      if (p.age < 1.1 && hh && !hh.dead) { const want = Math.atan2(hh.x - p.x, hh.z - p.z), cur = Math.atan2(p.vx, p.vz), a = cur + clamp(angDiff(cur, want), -0.55 * dt, 0.55 * dt), sp = Math.hypot(p.vx, p.vz); p.vx = Math.sin(a) * sp; p.vz = Math.cos(a) * sp; }
      if (Math.random() < 0.35) fxGlow(p.x, p.y, p.z, 0.12, [2.2, 0.8, 0.2], 0.5, { vy: 0.6, size1: 0.02 });
    },
  });
  sfx('impThrow', m.x, m.z);
}
function fireWispOrb(m, a) {
  const x = m.x, z = m.z, y = m.y + (m.fly || 0);
  const p = spawnProjectile({ kind: 'wispOrb', owner: 'enemy', x: x + Math.sin(a) * 0.3, y, z: z + Math.cos(a) * 0.3, dirX: Math.sin(a), dirZ: Math.cos(a), speed: 7.5, dmg: 7, r: 0.22, range: 20, life: 4, knock: 2, size: 0.36, trail: 0.45, color: PKINDS.wispOrb.color, element: 'wisp' });
  // aim slightly down at the hero's chest so orbs from a hovering wisp still pass through the hero's height band
  const h = G.hero, l = Math.hypot(h.x - x, h.z - z) || 1; p.vy = clamp((h.y + 1.0 - y) / l * 7.5, -3, 3);
  sfx('wispShoot', m.x, m.z, { pitch: 0.9 + rnd() * 0.25 });
}
/** Where the next boulder will land (lead a little); also kept on m.throwTarget during the wind-up (HUD landing circle). */
function boulderTarget(m, x, z) {
  const h = G.hero, T0 = Math.hypot(h.x - x, h.z - z) / 13;
  const tx = h.x + h.vx * T0 * 0.5, tz = h.z + h.vz * T0 * 0.5, A = G.world.arena;
  // round 3 (L2): the Moss Warden's pods land inside the arena's inner 70 % (never under the edge blur or the wall)
  if (m.warden && A && A.r) { const dx = tx - A.x, dz = tz - A.z, d = Math.hypot(dx, dz), R = A.r * 0.7; if (d > R) return { x: A.x + dx / d * R, z: A.z + dz / d * R }; }
  return { x: tx, z: tz };
}
function throwBoulder(m) {
  const h = G.hero, hp = m._handR, x = hp ? hp[0] : m.x + Math.sin(m.yaw) * 0.8, y = hp ? hp[1] + 0.2 : m.y + 2.8, z = hp ? hp[2] : m.z + Math.cos(m.yaw) * 0.8;
  const speed = 13, gr = 18;
  const tg = boulderTarget(m, x, z); let tx = tg.x, tz = tg.z; m.throwTarget = { x: tx, z: tz };
  const d = Math.hypot(tx - x, tz - z) || 1, T = Math.max(d / speed, 0.7), hs = d / T, ty = G.world.heightAt(tx, tz) + 0.6, vy = (ty - y + 0.5 * gr * T * T) / T;   // close targets get a higher lob (still ≥ 0.7 s to dodge)
  MSTATS.boulders++;
  const pod = !!m.warden;           // the Moss Warden throws a thorn pod: same arc and landing circle, leaves a bramble patch
  spawnProjectile({
    kind: 'golemBoulder', owner: 'enemy', x, y, z, vx: (tx - x) / d * hs, vy, vz: (tz - z) / d * hs, dmg: pod ? 14 : 18, r: 0.5, range: 30, life: 4, dropAfter: 0, gravity: gr, knock: pod ? 5 : 7, spin: 0, pod,
    onGround(p) { boulderImpact(p, true); if (p.pod) spawnBramble(p.x, p.z); },
    onBlock(p) { boulderImpact(p, false); },
    onHit(p) { boulderImpact(p, false); },
  });
  sfx('golemThrow', m.x, m.z);
}
function boulderImpact(p, ground) {
  fxDust(p.x, p.y - 0.3, p.z, 12, { size: 0.5, speed: 2.6, col: [0.6, 0.56, 0.52] }); fxSparks(p.x, p.y, p.z, 8, [1.2, 1.1, 1.0], { speed: 4 });
  addTrauma(0.25); sfx(ground ? 'boulderImpact' : 'boulderBlock', p.x, p.z);
  if (ground) {
    const h = G.hero; fxRing(p.x, p.y - 0.4, p.z, 0.3, 1.5, 0.3, [1.2, 1.0, 0.8]);
    if (h && dist2(h.x, h.z, p.x, p.z) < 1.4 * 1.4 && !p.dead) { const l = Math.hypot(h.x - p.x, h.z - p.z) || 1; damageHero(12, { from: p, knock: 6, dirX: (h.x - p.x) / l, dirZ: (h.z - p.z) / l, source: 'boulder' }); }
  }
}

// ============================================================================================ kinds
export const MONSTERS = {
  slime: {
    hp: 40, r: 0.5, h: 0.9, speed: 3.2, contact: 8, tint: null, sense: SENSE.near, appear: 'rise',
    init(m, o) { m.hop = rnd(); m.hopRate = 1 / (0.85 + rnd() * 0.25); if (o.big) { m.scale = 1.55; m.hp = m.maxHp = 70; m.r = 0.75; m.h = 1.3; m.big = true; } },
    update(m, dt) {
      const h = G.hero, slow = m.slowT > 0 ? 1 - m.slowK : 1;
      const rate = m.aware ? m.hopRate : m.hopRate * 0.55, prev = m.hop; m.hop = (m.hop + dt * rate * slow) % 1;
      if (prev < 0.22 && m.hop >= 0.22) sfx('slimeHop', m.x, m.z, { detail: true, gain: 0.5 });
      if (prev < 0.6 && m.hop >= 0.6) fxDust(m.x, m.y, m.z, 3, { size: 0.25, col: [0.45, 0.6, 0.35] });
      const air = m.hop > 0.22 && m.hop < 0.6;
      if (m.aware && heroOk()) {
        const wp = G.world.waypoint(m.x, m.z, h.x, h.z, m.r, m.wp || (m.wp = {})), dx = wp.x - m.x, dz = wp.z - m.z;
        if (!air) m.yaw += clamp(angDiff(m.yaw, Math.atan2(dx, dz)), -6 * dt, 6 * dt);
        if (air) { m.vx = Math.sin(m.yaw) * this.speed * slow; m.vz = Math.cos(m.yaw) * this.speed * slow; } else brake(m, dt);
      } else if (air) { m.vx = Math.sin(m.yaw) * 0.8; m.vz = Math.cos(m.yaw) * 0.8; if (prev < 0.22) m.yaw += (rnd() - 0.5) * 1.5; } else brake(m, dt);
    },
    onDeath(m) {
      if (m.big) for (const s of [-1, 1]) { const c = spawnMonster('slime', m.x + s * 0.6, m.z - s * 0.4, { noAppear: true, enc: m.enc }); c.aware = true; c.st = 'engage'; c.kx = s * 3; c.home = { x: m.home.x, z: m.home.z }; }
    },
  },

  goblin: {
    hp: 60, r: 0.42, h: 1.15, speed: 3.6, rush: 4.8, sense: SENSE.near, appear: 'stepout', melee: true,
    update(m, dt) {
      const h = G.hero; if (!m.aware) { wander(m, dt); return; }
      if (!heroOk()) { brake(m, dt); return; }
      const d = heroDist(m), t = m.stT;
      if (m.st === 'engage') {
        const direct = G.world.waypoint(m.x, m.z, h.x, h.z, m.r, m.wp || (m.wp = {})).direct;
        if (d < 2.3 && direct && wantToken(m, 'melee')) { setSt(m, 'wind'); m.lunge = 0; sfx('goblinWind', m.x, m.z); return; }
        if (m.token === null && d < 4.5 && TOKENS.active('melee') >= 2) {
          // waiting for a turn: hold a slot on the ring round the hero (surround slots)
          const a = m.slotA === undefined ? Math.atan2(m.x - h.x, m.z - h.z) : m.slotA, R = 2.9;
          steerTo(m, h.x + Math.sin(a) * R, h.z + Math.cos(a) * R, 2.6, dt, { noFace: true }); faceTo(m, h.x, h.z, 8, dt);
        } else steerTo(m, h.x, h.z, d > 4 ? this.rush : this.speed, dt, { turn: 12 });
      } else if (m.st === 'wind') {
        // 0.35 s wind-up: club raised (telegraph); tracks the hero for 0.2 s, then commits
        brake(m, dt, 16); if (t < 0.2) faceTo(m, h.x, h.z, 14, dt);
        if (t >= 0.35) { setSt(m, 'swing'); m.hitDone = false; const l = Math.max(0.01, d - 1.0); m.lungeV = Math.min(7, l / 0.1); sfx('goblinSwing', m.x, m.z); }
      } else if (m.st === 'swing') {
        // gap close: lunge to ~0.3 short of the hero over the 0.1 s strike (creatures-ai §3 magnetism)
        const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw); m.vx = fx * m.lungeV; m.vz = fz * m.lungeV;
        if (!m.hitDone && t >= 0.07) {
          m.hitDone = true; telegraphDone(m, 0.35);
          const ang = Math.abs(angDiff(m.yaw, Math.atan2(h.x - m.x, h.z - m.z)));
          if (d < 1.55 + h.r && ang < 1.25) { if (damageHero(12, { from: m, knock: 5.5, dirX: (h.x - m.x) / (d || 1), dirZ: (h.z - m.z) / (d || 1), source: 'goblin' })) fxSparks(h.x, h.y + 1, h.z, 6, [1.4, 1.2, 0.9]); }
          fxDust(m.x + fx * 1.1, m.y, m.z + fz * 1.1, 4, { size: 0.25 });
        }
        if (t >= 0.1) setSt(m, 'recover');
      } else if (m.st === 'recover') { brake(m, dt, 10); if (t >= 0.5) endAttack(m); }               // hold the end pose: the punish window
    },
  },

  archer: {
    hp: 45, r: 0.36, h: 1.55, speed: 3.0, sense: SENSE.far, appear: 'stepout', ranged: true,
    update(m, dt) {
      const h = G.hero; if (!m.aware) { wander(m, dt); return; }
      if (!heroOk()) { brake(m, dt); return; }
      const d = heroDist(m), t = m.stT;
      if (m.st === 'engage') {
        const los = losHero(m, 1.25);
        m.reposT = (m.reposT || 0) - dt;
        if (!los) {
          // reposition to get a line of sight: candidates on the preferred ring, nearest free one that sees the hero
          if (m.reposT <= 0 || !m.rp) { m.rp = findShotSpot(m, 8.5); m.reposT = 0.7; }
          if (m.rp) steerTo(m, m.rp.x, m.rp.z, this.speed, dt); else steerTo(m, h.x, h.z, this.speed, dt);
          m.losT = 0;
        } else {
          m.losT = (m.losT || 0) + dt; m.rp = null;
          if (d < 6.5) { const ax = m.x - h.x, az = m.z - h.z, l = Math.hypot(ax, az) || 1; steerTo(m, m.x + ax / l * 3 + az / l * m.side, m.z + az / l * 3 - ax / l * m.side, this.speed * 1.15 * (d < 3 ? 1.4 : 1), dt, { noFace: true, accel: d < 3 ? 18 : 12 }); }   // backs off faster inside 3 u
          else if (d > 10.5) steerTo(m, h.x, h.z, this.speed, dt, { noFace: true });
          else brake(m, dt, 8);
          faceTo(m, h.x, h.z, 7, dt);
          if (m.losT > 0.25 && d > 4.5 && d < 13 && wantToken(m, 'ranged')) { setSt(m, 'aim'); m.aimX = h.x; m.aimZ = h.z; m.aimY = h.y + 1.05; sfx('archerDraw', m.x, m.z); }
        }
      } else if (m.st === 'aim') {
        // 0.6 s aim with a visible line: tracks for 0.42 s, then locks (the dodge window), then looses
        brake(m, dt, 14);
        if (t < 0.42) { m.aimX = lerp(m.aimX, h.x, 1 - Math.exp(-14 * dt)); m.aimZ = lerp(m.aimZ, h.z, 1 - Math.exp(-14 * dt)); m.aimY = h.y + 1.05; faceTo(m, h.x, h.z, 12, dt); }
        m.aimPitch = -Math.atan2(m.aimY - (m.y + 1.25), Math.hypot(m.aimX - m.x, m.aimZ - m.z)) * 0.5;
        if (t >= 0.6) { telegraphDone(m, 0.6); shootArrow(m, m.aimX, m.aimY, m.aimZ); setSt(m, 'loose'); }
      } else if (m.st === 'loose') { brake(m, dt); if (t >= 0.12) setSt(m, 'recover'); }
      else if (m.st === 'recover') { brake(m, dt); if (t >= 0.4) endAttack(m); }
    },
  },

  imp: {
    hp: 50, r: 0.36, h: 1.0, speed: 3.4, sense: SENSE.far, appear: 'stepout', ranged: true,
    update(m, dt) {
      const h = G.hero; if (!m.aware) { wander(m, dt); return; }
      if (!heroOk()) { brake(m, dt); return; }
      const d = heroDist(m), t = m.stT;
      if (m.st === 'engage') {
        const ax = m.x - h.x, az = m.z - h.z, l = Math.hypot(ax, az) || 1;
        m.kiteT = (m.kiteT || 0) - dt; if (m.kiteT <= 0) { m.side = rnd() < 0.5 ? -1 : 1; m.kiteT = 1.2 + rnd(); }
        if (d < 5.2) steerTo(m, m.x + ax / l * 3 + az / l * m.side * 1.5, m.z + az / l * 3 - ax / l * m.side * 1.5, 4.4, dt, { noFace: true });       // kite away
        else if (d > 9.5) steerTo(m, h.x, h.z, this.speed, dt, { noFace: true });
        else steerTo(m, m.x + az / l * m.side * 2, m.z - ax / l * m.side * 2, 1.6, dt, { noFace: true });                                         // strafe
        faceTo(m, h.x, h.z, 8, dt);
        if (d > 4 && d < 13 && losHero(m, 1.05) && wantToken(m, 'ranged')) { setSt(m, 'charge'); sfx('impCharge', m.x, m.z); }
      } else if (m.st === 'charge') {
        // 0.7 s: an orb grows over the head (telegraph), then a slow throw
        brake(m, dt, 10); faceTo(m, h.x, h.z, 8, dt);
        const k = sat(t / 0.7); if (Math.random() < 0.7) fxGlow(m.x, m.y + 1.15 + 0.1 * k, m.z, 0.2 + 0.45 * k, [2.4, 0.9, 0.25], 0.08);
        if (t >= 0.7) { telegraphDone(m, 0.7); throwImpOrb(m); setSt(m, 'throw'); }
      } else if (m.st === 'throw') { brake(m, dt); if (t >= 0.12) setSt(m, 'recover'); }
      else if (m.st === 'recover') { brake(m, dt); if (t >= 0.5) endAttack(m); }
    },
  },

  bat: {
    hp: 24, r: 0.38, h: 0.6, speed: 5.5, fly: true, hover: 2.35, sense: SENSE.far, appear: 'flyin', melee: true, knockK: 1.3,
    update(m, dt) {
      const h = G.hero, t = m.stT;
      m.fly = damp(m.fly, m.flyT === undefined ? this.hover : m.flyT, 5, dt);
      if (!m.aware) { m.flyT = this.hover + Math.sin(G.time * 2 + m.id) * 0.2; wander(m, dt); return; }
      if (!heroOk()) { m.flyT = 2.4; brake(m, dt, 3); return; }
      const d = heroDist(m);
      if (m.st === 'engage') {
        // erratic flutter round the hero (noise on the orbit angle and radius)
        m.orbA = (m.orbA === undefined ? Math.atan2(m.x - h.x, m.z - h.z) : m.orbA) + dt * m.side * (0.9 + 0.6 * Math.sin(G.time * 1.7 + m.id));
        const R = 3.6 + Math.sin(G.time * 2.3 + m.id * 3) * 0.9, jx = Math.sin(G.time * 5.1 + m.id) * 0.7, jz = Math.cos(G.time * 4.3 + m.id * 2) * 0.7;
        steerTo(m, h.x + Math.sin(m.orbA) * R + jx, h.z + Math.cos(m.orbA) * R + jz, this.speed, dt, { accel: 5, noFace: true });
        faceTo(m, h.x, h.z, 6, dt); m.flyT = this.hover + Math.sin(G.time * 3.1 + m.id) * 0.25; m.bank = clamp(m.vx * 0.05, -0.4, 0.4);
        m.engT = (m.engT || 0) + dt;
        if (m.engT > 1.2 && d > 2.2 && d < 6.5 && wantToken(m, 'melee')) { setSt(m, 'tele'); m.flyT = 2.7; sfx('batScreech', m.x, m.z); }
      } else if (m.st === 'tele') {
        // 0.55 s: climbs, shakes, eyes flare; locks the target point at 0.4 s
        brake(m, dt, 8); faceTo(m, h.x, h.z, 12, dt);
        if (t < 0.4) { m.dx = h.x; m.dz = h.z; }
        if (t >= 0.55) { const ax = m.dx - m.x, az = m.dz - m.z, l = Math.hypot(ax, az) || 1; m.ddx = ax / l; m.ddz = az / l; m.diveLen = l + 1.6; m.hitDone = false; setSt(m, 'dive'); m.flyT = 0.7; sfx('batDive', m.x, m.z); telegraphDone(m, 0.55); }
      } else if (m.st === 'dive') {
        m.vx = m.ddx * 11; m.vz = m.ddz * 11; m.fly = damp(m.fly, 0.75, 9, dt); m.yaw = Math.atan2(m.ddx, m.ddz);
        if (!m.hitDone && d < 0.55 + h.r) { m.hitDone = true; damageHero(8, { from: m, knock: 4, dirX: m.ddx, dirZ: m.ddz, source: 'bat' }); }
        if (t * 11 > m.diveLen || t > 0.6) { setSt(m, 'climb'); m.flyT = this.hover; }
      } else if (m.st === 'climb') { brake(m, dt, 4); if (t >= 0.6) { m.engT = 0; endAttack(m); } }
    },
  },

  wisp: {
    hp: 40, r: 0.36, h: 0.8, speed: 2.4, fly: true, hover: 1.3, sense: SENSE.far, appear: 'flyin', ranged: true, knockK: 0.6,
    update(m, dt) {
      const h = G.hero, t = m.stT;
      m.fly = damp(m.fly, this.hover, 3, dt);
      if (!m.aware) { wander(m, dt); return; }
      if (!heroOk()) { brake(m, dt, 2); return; }
      const d = heroDist(m), ax = m.x - h.x, az = m.z - h.z, l = Math.hypot(ax, az) || 1;
      if (m.st === 'engage') {
        const want = d < 7 ? 1.2 : d > 10 ? -1.2 : 0;
        steerTo(m, m.x + ax / l * want * 2 + az / l * m.side * 1.4, m.z + az / l * want * 2 - ax / l * m.side * 1.4, this.speed, dt, { accel: 3, noFace: true });
        faceTo(m, h.x, h.z, 5, dt);
        m.engT = (m.engT || 0) + dt;
        if (m.engT > 1.0 && d < 13 && losHero(m, m.fly) && wantToken(m, 'ranged')) { setSt(m, 'inflate'); sfx('wispCharge', m.x, m.z); }
      } else if (m.st === 'inflate') {
        brake(m, dt, 6); faceTo(m, h.x, h.z, 6, dt);
        if (t >= 0.8) {
          // the fan: three orbs, each with a small random delay so it does not read as one blob
          const base = Math.atan2(h.x - m.x, h.z - m.z); m.shots = [-0.32, 0, 0.32].map((o) => ({ a: base + o, t: rnd() * 0.09 })); telegraphDone(m, 0.8); setSt(m, 'fire');
        }
      } else if (m.st === 'fire') {
        brake(m, dt, 6);
        for (const s of m.shots) if (!s.done && t >= s.t) { s.done = true; fireWispOrb(m, s.a); }
        if (t >= 0.18) setSt(m, 'recover');
      } else if (m.st === 'recover') { brake(m, dt, 3); if (t >= 1.0) { m.engT = 0; endAttack(m); } }
    },
  },

  golem: {
    hp: 1150, r: 1.25, h: 3.4, speed: 1.5, sense: SENSE.far, appear: 'none', boss: true, knockK: 0.06, contact: 0,
    init(m) { m.scale = 1.3; m.r = 1.5; m.h = 4.4; m.st = 'dormant'; m.invulnT = 1e9; m.phaseN = 0; m.atkCd = 1.2; m.name = 'Stone Golem'; m.next = 'slam'; if (G.level === 2) { m.warden = true; m.name = 'Moss Warden'; } },
    update(m, dt) { updateGolem(m, dt); },
  },
};

/** Candidate spots on a ring round the hero that see the hero, nearest to the archer first. */
function findShotSpot(m, R) {
  const h = G.hero, W = G.world, base = Math.atan2(m.x - h.x, m.z - h.z);
  let best = null, bd = 1e9;
  for (const o of [0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.45, -1.45, 0]) {
    const a = base + o, x = h.x + Math.sin(a) * R, z = h.z + Math.cos(a) * R;
    if (W.excess(x, z) > -0.4 || W.insideObstacle(x, z, m.r + 0.1, null, 'move')) continue;
    if (!W.lineOfSight(x, z, h.x, h.z, W.heightAt(x, z) + 1.25)) continue;
    const d = Math.hypot(x - m.x, z - m.z); if (d < bd) { bd = d; best = { x, z }; }
  }
  return best;
}

// ============================================================================================ golem (boss)
function bossPhase(m, phase) { MSTATS.bossPhases.push(phase); bus.emit('bossPhase', { phase, name: m.name, hp: m.hp, maxHp: m.maxHp }); }
function summonBats(m, n) {
  const W = G.world, h = G.hero;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd(), R = 4 + rnd() * 2.5, x = W.arena.x + Math.sin(a) * R, z = W.arena.z + Math.cos(a) * R;
    const b = spawnMonster('bat', x, z, { enc: m.enc, summoned: true }); b.summoned = true; b.pendingAlert = 1.0 + i * 0.2;
    // summons drop in from above their spot (the room is sealed: they never fly in from outside it)
    if (b.st === 'appear' && b.appearType === 'flyin') { b.ax0 = b.ax1 + 0.4; b.az0 = b.az1 + 0.4; b.x = b.ax0; b.z = b.az0; }
  }
  bus.emit('bossSummon', { n }); sfx('batFlyIn', h.x, h.z);
}
function updateGolem(m, dt) {
  const h = G.hero, t = m.stT, W = G.world;
  const ok = heroOk(), d = ok ? heroDist(m) : 99;
  if (m.st === 'dormant') {
    // the boss room (bossroom.js) spawns it when the hero is inside and sets forceWake; a golem staged by a reel
    // without the room still wakes by distance
    brake(m, dt, 20);
    if (ok && (m.forceWake || d < 11)) {
      m.forceWake = false; G.boss = m; m.rejoin = !!m.woken; setSt(m, 'wake');
      if (!m.rejoin) bossPhase(m, 'intro');
      sfx('golemWake', m.x, m.z); addTrauma(m.rejoin ? 0.3 : 0.5); fxDust(m.x, m.y, m.z, 24, { size: 0.7, speed: 3.5 });
    }
    return;
  }
  if (m.st === 'wake') {
    // rises out of the paving (first 60 % of the intro), then turns to the hero; after a respawn the short version
    const dur = m.rejoin ? 0.8 : 1.6;
    m.yOff = -(m.h * (m.scale || 1)) * 0.95 * (1 - easeOut(sat(t / (dur * 0.6))));
    if (Math.random() < 0.4) fxDust(m.x + (rnd() - 0.5) * 2.5, m.y, m.z + (rnd() - 0.5) * 2.5, 2, { size: 0.5 });
    if (ok) faceTo(m, h.x, h.z, 1.5, dt);
    if (t >= dur) {
      m.yOff = 0; m.invulnT = 0; m.aware = true; setSt(m, 'idle');
      if (m.rejoin) m.atkCd = 1.4; else { m.phaseN = 1; bossPhase(m, 1); queueTip(m.warden ? 'warden' : 'golem'); }
    }
    return;
  }
  const frac = m.hp / m.maxHp;
  if (m.phaseN === 1 && frac <= 0.5 && (m.st === 'idle' || m.st === 'walk')) { m.phaseN = 2; setSt(m, 'roar'); m.invulnT = 1.0; m.summonN = 3; m.next = 'slam'; sfx('golemRoar', m.x, m.z); addTrauma(0.5); }
  else if (m.phaseN === 2 && frac <= 0.25 && !m.summon2 && (m.st === 'idle' || m.st === 'walk')) { m.summon2 = true; setSt(m, 'roar'); m.invulnT = 1.0; m.summonN = 2; sfx('golemRoar', m.x, m.z); addTrauma(0.4); }
  m.rageK = damp(m.rageK || 0, m.phaseN >= 2 ? 1 : 0, 2, dt);
  // stone skin: outside the punish windows (slam recovery, the throw, the end of a roar; the rune flares open) the
  // weakness table's golem row applies (game.js WEAK: sword 0.5, bow 0.4, fire 0.5, ice 1.2, whirlwind 0.3); inside
  // them every skill deals full damage. Round 2 replaced the ×8 spell factor with this table.
  m.exposed = m.st === 'slamRec' || m.st === 'throw' || (m.st === 'roar' && t > 0.9);
  m.exposeK = damp(m.exposeK || 0, m.exposed ? 1 : 0, 10, dt);
  const p2 = m.phaseN >= 2, speed = p2 ? 1.9 : 1.5;
  switch (m.st) {
    case 'roar':
      brake(m, dt, 20);
      if (t >= 0.9 && m.summonN) { summonBats(m, m.summonN); if (m.summonN === 3) bossPhase(m, 2); m.summonN = 0; }
      if (t >= 1.2) { setSt(m, 'idle'); m.atkCd = 0.6; }
      break;
    case 'idle': case 'walk': {
      if (!ok) { brake(m, dt); setSt(m, 'idle'); break; }
      m.atkCd -= dt;
      faceTo(m, h.x, h.z, p2 ? 2.6 : 2.0, dt);
      if (d > 3.4) { steerTo(m, h.x, h.z, speed, dt, { noFace: true, accel: 4 }); if (m.st !== 'walk') m.st = 'walk'; } else { brake(m, dt, 6); m.st = 'idle'; }
      // heavy footsteps (sound + dust + a little shake)
      const before = Math.floor((m.phase || 0) / PI);
      if (m.stepMark !== before) { m.stepMark = before; if (m.speedK > 0.2) { sfx('golemStep', m.x, m.z, { gain: 0.7 }); fxDust(m.x, m.y, m.z, 4, { size: 0.45 }); addTrauma(0.08); } }
      if (m.atkCd <= 0) {
        // slam and throw alternate at any range (a hero hugging its legs still gets a high lob, ≥ 0.7 s to dodge,
        // landing at its feet); a far hero always gets the throw. Before round 2 a close hero only ever saw slams.
        const slam = m.next === 'slam' && d < 8;
        if (slam) { setSt(m, 'slamWind'); m.cx = m.x + Math.sin(m.yaw) * 1.2; m.cz = m.z + Math.cos(m.yaw) * 1.2; m.cy = W.heightAt(m.cx, m.cz); sfx('golemWind', m.x, m.z); m.next = 'throw'; }
        else { setSt(m, 'throwWind'); m.thrown = false; m.next = 'slam'; }
      }
      break;
    }
    case 'slamWind':
      // 1.2 s: fists up, a ring shrinks onto the impact point (reverse ring telegraph, creatures-ai §4)
      brake(m, dt, 20);
      if (t >= 1.2) { setSt(m, 'slam'); m.hitDone = false; }
      break;
    case 'slam':
      if (!m.hitDone && t >= 0.08) {
        m.hitDone = true; telegraphDone(m, 1.2);
        sfx('golemSlam', m.cx, m.cz); addTrauma(0.7); hitStop('heavy'); fxLight(m.cx, m.cy + 0.6, m.cz, 0xffc080, 10, 9, 0.35);
        fxDust(m.cx, m.cy, m.cz, 22, { size: 0.7, speed: 4.2 }); fxSparks(m.cx, m.cy + 0.2, m.cz, 14, [1.3, 1.1, 0.8], { speed: 6, size: 0.14 });
        slamImpact(m.cx, m.cy, m.cz);
        if (ok && Math.hypot(h.x - m.cx, h.z - m.cz) < 2.3) { const l = Math.hypot(h.x - m.cx, h.z - m.cz) || 1; damageHero(20, { from: m, knock: 9, dirX: (h.x - m.cx) / l, dirZ: (h.z - m.cz) / l, source: 'golemSlam' }); }
        spawnShock(m.cx, m.cy, m.cz, 0);
        if (p2) spawnShock(m.cx, m.cy, m.cz, 0.55);                                           // phase 2: a second ring follows
      }
      if (t >= 0.12) setSt(m, 'slamRec');
      break;
    case 'slamRec':
      brake(m, dt, 20);
      if (t >= (p2 ? 0.7 : 0.95)) { setSt(m, 'idle'); m.atkCd = p2 ? 1.0 + rnd() * 0.5 : 1.6 + rnd() * 0.6; }        // the punish window
      break;
    case 'throwWind':
      brake(m, dt, 20); if (ok) { faceTo(m, h.x, h.z, 3, dt); m.throwTarget = boulderTarget(m, m.x, m.z); }   // tracks the hero (G draws it)
      if (t >= 0.3 && !m.lifted) { m.lifted = true; sfx('golemLift', m.x, m.z); const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw); fxDust(m.x + fx * 0.9 - fz * 0.9, m.y, m.z + fz * 0.9 + fx * 0.9, 10, { size: 0.5 }); }
      if (t >= 0.9) { setSt(m, 'throw'); m.lifted = false; }
      break;
    case 'throw':
      brake(m, dt, 20);
      if (!m.thrown && t >= 0.05) { m.thrown = true; telegraphDone(m, 0.9); if (ok) throwBoulder(m); }
      if (t >= 0.8) { setSt(m, 'idle'); m.throwTarget = null; m.atkCd = p2 ? 0.8 + rnd() * 0.4 : 1.3 + rnd() * 0.5; }
      break;
    default: setSt(m, 'idle');
  }
}
/** Slam landing (M3): a bright ground ring that reaches the impact radius (2.3) in ~0.15 s, a dust ring rolling out
 * along it, and 5 stone blocks thrown up (debris pieces, actors.js). */
function slamImpact(x, y, z) {
  fxRing(x, y, z, 0.4, 2.4, 0.15, [2.2, 1.5, 0.8], { width: 0.35 }); fxRing(x, y, z, 0.3, 3.2, 0.32, [1.2, 0.8, 0.45], { width: 0.18, a: 0.7 });
  fxGlow(x, y + 0.3, z, 3.2, [1.8, 1.3, 0.8], 0.12);
  for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; fxDust(x + Math.sin(a) * 1.2, y, z + Math.cos(a) * 1.2, 1, { size: 0.6, speed: 0.4, vx: Math.sin(a) * 4.5, vz: Math.cos(a) * 4.5, a: 0.6 }); }
  for (let k = 0; k < 5; k++) {
    const a = rnd() * TAU, r = 0.4 + rnd() * 0.8, sc = 0.32 + rnd() * 0.22;
    addDebris(MK.shard, xf(MS[39], null, x + Math.sin(a) * r, y + 0.2, z + Math.cos(a) * r, rnd() * 3, rnd() * 3, 0, sc, sc * 0.8, sc), [1.05, 1.0, 0.95], Math.sin(a) * (2 + rnd() * 2), 5 + rnd() * 3, Math.cos(a) * (2 + rnd() * 2), 8, 1.6 + rnd() * 0.6, { bounce: 0.25 });
  }
}
// ---- Moss Warden bramble patches: a thorn pod that lands grows a patch (0.5 s, no damage while it grows: a ring of
// thorn tiles closes in and the stems rise), which then hurts a hero standing in it (8, once per 0.9 s, small push) for
// 4.5 s and withers over the last 0.6 s. Like the traps, a rolling hero is never hurt by it (the whole roll).
export const BRAMBLE = { grow: 0.5, life: 5.0, wither: 0.6, r: 1.6, dmg: 8, every: 0.9, max: 5 };
const BRAMBLES = [];
function spawnBramble(x, z) {
  const W = G.world; if (W.excess(x, z) > 0.5) return;
  if (BRAMBLES.length >= BRAMBLE.max) BRAMBLES.shift();
  BRAMBLES.push({ x, z, y: W.heightAt(x, z), t: 0, cd: 0, seed: rnd() * 100, hits: 0, dodged: 0 });
  MSTATS.brambles = (MSTATS.brambles || 0) + 1;
}
const brambleLive = (b) => b.t >= BRAMBLE.grow && b.t < BRAMBLE.life - 0.2;
function updateBrambles(dt) {
  const h = G.hero;
  for (let i = BRAMBLES.length - 1; i >= 0; i--) {
    const b = BRAMBLES[i]; b.t += dt; b.cd = Math.max(0, b.cd - dt);
    if (b.t >= BRAMBLE.life) { BRAMBLES.splice(i, 1); continue; }
    if (!b.burst && b.t >= BRAMBLE.grow) {          // the pod bursts: the patch is live from now on
      b.burst = true; sfx('spikeUp', b.x, b.z, { gain: 0.7, pitch: 0.8 });
      fxSparks(b.x, b.y + 0.4, b.z, 12, [1.0, 1.4, 0.45], { speed: 4 }); fxGlow(b.x, b.y + 0.3, b.z, 1.6, [1.4, 1.8, 0.5], 0.16);
    }
    if (!h || h.dead || !brambleLive(b) || G.phase !== 'play') continue;
    const dx = h.x - b.x, dz = h.z - b.z, d = Math.hypot(dx, dz);
    if (d > BRAMBLE.r + h.r * 0.4) continue;
    if (h.state === 'roll') { if (b.cd <= 0) { b.dodged++; b.cd = 0.3; MSTATS.brambleDodged = (MSTATS.brambleDodged || 0) + 1; } continue; }
    if (b.cd > 0) continue;
    const l = d || 1;
    if (damageHero(BRAMBLE.dmg, { from: b, knock: 3, dirX: dx / l, dirZ: dz / l, source: 'trap', trap: 'bramble' })) { b.hits++; MSTATS.brambleHits = (MSTATS.brambleHits || 0) + 1; fxSparks(h.x, h.y + 0.5, h.z, 6, [0.9, 1.2, 0.5], { speed: 3 }); }
    b.cd = BRAMBLE.every;
  }
}
function drawBrambles() {
  const W = G.world;
  for (const b of BRAMBLES) {
    const g = smooth(0, BRAMBLE.grow, b.t), wi = 1 - smooth(BRAMBLE.life - BRAMBLE.wither, BRAMBLE.life, b.t), k = g * wi;
    // round 2 (L2): a dark-green thorny patch; while it grows (0.5 s, harmless) the pod sits in the middle swelling and
    // blinking and a bright rim fills round the edge like a clock; at the burst the rim flashes, then stays thorn-lit
    markDisc(b.x, b.y + 0.04, b.z, BRAMBLE.r, [0.03, 0.1, 0.02], 0.75 * wi * Math.max(0.35, g), { fill: 0.7, edge: 0, w: 0 });
    drawRing(b.x, b.y, b.z, BRAMBLE.r, [0.12 * wi, 0.3 * wi, 0.06 * wi], { width: 0.16, fill: 0.85, yAt: W.heightAt });
    if (b.t < BRAMBLE.grow) {
      const u = b.t / BRAMBLE.grow, bl = Math.floor(G.time * 16) % 2;
      drawRing(b.x, b.y, b.z, BRAMBLE.r, [1.5, 1.9, 0.4], { width: 0.13, fill: 0.85, arc: u, yAt: W.heightAt, lift: 0.07 });
      const ps = 0.95 * (1 + 0.55 * u * u);
      MK.wPod.put(xf(MS[38], null, b.x, b.y + 0.35 * ps, b.z, 0, b.seed, 0, ps, ps * (1 - 0.12 * Math.sin(G.time * 30)), ps), bl ? 0.5 : 0, null);
    } else {
      const fk = 1 - sat((b.t - BRAMBLE.grow) / 0.18);
      drawRing(b.x, b.y, b.z, BRAMBLE.r, fk > 0 ? [2.4 * fk + 0.8, 2.4 * fk + 1.1, 1.6 * fk + 0.25] : [0.8 * wi, 1.1 * wi, 0.25 * wi], { width: 0.1, fill: 0.5, yAt: W.heightAt, lift: 0.07 });
    }
    for (let i = 0; i < 8; i++) {                                     // thorn stems leaning out round the rim
      const a = i / 8 * TAU + b.seed, x = b.x + Math.sin(a) * BRAMBLE.r * 0.92, z = b.z + Math.cos(a) * BRAMBLE.r * 0.92, sc = 0.7 * Math.max(0.05, k);
      MK.bramble.put(xf(MS[33], null, x, W.heightAt(x, z) - 0.05, z, 0.35 * Math.cos(a), a, 0.35 * Math.sin(a), sc, sc * (0.7 + 0.5 * g), sc), 0, null);
    }
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39 + b.seed, r = BRAMBLE.r * (i === 0 ? 0 : 0.35 + 0.6 * ((i * 0.618 + b.seed) % 1)), x = b.x + Math.sin(a) * r, z = b.z + Math.cos(a) * r;
      const sc = (0.75 + 0.35 * ((i * 0.37 + b.seed) % 1)) * Math.max(0.05, k);
      MK.bramble.put(xf(MS[33], null, x, W.heightAt(x, z) - 0.05, z, 0, a * 1.7, 0, sc, sc * (0.8 + 0.4 * g), sc), 0, null);
    }
  }
}
function spawnShock(x, y, z, delay) { SHOCK.push({ x, y, z, R: 1.2, speed: 6.5, max: 10.5, band: 0.42, hit: false, dodged: false, t: -delay }); MSTATS.shockwaves++; }
function updateShockwaves(dt) {
  const h = G.hero;
  for (let i = SHOCK.length - 1; i >= 0; i--) {
    const w = SHOCK[i]; w.t += dt; if (w.t < 0) continue;
    if (!w.started) { w.started = true; sfx('shockwave', w.x, w.z); }
    w.R += w.speed * dt;
    if (w.R > w.max) { swapRemove(SHOCK, i); continue; }
    if (Math.random() < 0.5) { const a = Math.random() * TAU; fxDust(w.x + Math.sin(a) * w.R, w.y, w.z + Math.cos(a) * w.R, 1, { size: 0.45, speed: 1.2 }); }
    if (!h || h.dead || w.hit || Math.abs(h.y - w.y) > 1.2) continue;
    const dH = Math.hypot(h.x - w.x, h.z - w.z);
    if (Math.abs(dH - w.R) < w.band + h.r * 0.4) {
      // damage only in the ring band; roll i-frames (and hurt invulnerability) make damageHero refuse it
      const l = dH || 1;
      if (damageHero(G.level === 2 ? 12 : 16, { from: w, knock: 6, dirX: (h.x - w.x) / l, dirZ: (h.z - w.z) / l, source: 'shockwave' })) { w.hit = true; MSTATS.ringHits++; }   // L2 (round 3): 12, the Warden's brambles already crowd the court
      else if (h.state === 'roll' && !w.dodged) { w.dodged = true; MSTATS.ringDodged++; }
    }
  }
}

// ============================================================================================ spawning
const PLACEHOLDER_TINT = { golem: [0.8, 0.78, 0.75] };
export function spawnMonster(kind, x, z, o = {}) {
  ensureInit();
  let def = MONSTERS[kind], placeholder = false, k = kind;
  if (!def || !hasPoser(kind)) { def = MONSTERS.slime; placeholder = true; k = 'slime'; }
  const W = G.world;
  const m = {
    id: nextId++, kind: k, wanted: kind, def, placeholder, x, z, y: W.heightAt(x, z), yaw: Math.atan2(G.hero ? G.hero.x - x : 0, G.hero ? G.hero.z - z : 1),
    vx: 0, vz: 0, kx: 0, kz: 0, hp: def.hp, maxHp: def.hp, r: def.r, h: def.h, flash: 0, flinch: 0, dead: false, aware: false, scale: 1,
    tint: placeholder ? (PLACEHOLDER_TINT[kind] || [1, 1, 1]) : def.tint || null, contactCd: 0, burnT: 0, slowT: 0, enc: o.enc, home: { x, z },
    st: 'idle', stT: 0, phase: rnd() * TAU, speedK: 0, token: null, side: rnd() < 0.5 ? -1 : 1, fly: def.fly ? def.hover : 0, invulnT: 0, knockK: def.knockK, summoned: !!o.summoned,
  };
  if (def.init) def.init(m, o);
  if (G.level === 2 && !placeholder) { const nt = NIGHT_TINT[k]; if (nt && !m.tint) m.tint = nt; if (k === 'slime') m.kit = 'slimeGlow'; m.night = true; }
  if (o.big && placeholder) { m.scale = 1.55; m.hp = m.maxHp = 70; m.r = 0.75; m.h = 1.3; m.big = true; }
  if (def.boss) m.boss = true;
  if (!o.noAppear && def.appear && def.appear !== 'none') startAppear(m, def.appear, o);
  MSTATS.spawned[k] = (MSTATS.spawned[k] || 0) + 1;
  G.monsters.push(m);
  return m;
}

const HIDE_KINDS = new Set(['pine', 'birch', 'boulder', 'rockS', 'crate', 'crateStack', 'barrel', 'stump', 'pillar', 'pillarBroken', 'wallLow', 'tower', 'shrine', 'lantern', 'milestone']);
/** A spot just behind an obstacle near (x, z), as seen from the hero (monsters step out from there). */
function hideSpot(x, z, r) {
  const W = G.world, h = G.hero; if (!h) return null;
  let best = null, bs = 1e9;
  for (const o of W.obstaclesNear(x, z, 7).slice()) {
    if (!o.move || !HIDE_KINDS.has(o.kind)) continue;
    const ax = o.x - h.x, az = o.z - h.z, al = Math.hypot(ax, az) || 1, R = (o.type === 'circle' ? o.r : Math.min(o.hx, o.hz) + 0.3) + r + 0.25;
    const sx = o.x + ax / al * R, sz = o.z + az / al * R;
    if (W.excess(sx, sz) > 0.2 || W.insideObstacle(sx, sz, r + 0.05, null, 'move')) continue;
    const d = Math.hypot(sx - x, sz - z); if (d > 6.5) continue;
    if (d < bs) { bs = d; best = { x: sx, z: sz }; }
  }
  return best;
}
function startAppear(m, type, o) {
  const W = G.world, h = G.hero;
  m.st = 'appear'; m.stT = 0; m.appearType = type;
  if (type === 'rise') { m.appearDur = 0.75; m.invulnT = 0.75; m.yOff = -(m.h * (m.scale || 1)); fxDust(m.x, m.y, m.z, 8, { size: 0.35, col: [0.55, 0.5, 0.38] }); sfx('monsterRise', m.x, m.z, { detail: true }); }
  else if (type === 'flyin') {
    // from off-screen: high and far on the side away from the hero, swooping down to the spot
    const ax = h ? m.x - h.x : 1, az = h ? m.z - h.z : 0, l = Math.hypot(ax, az) || 1, side = m.side;
    const dx = ax / l * 0.6 + (-az / l) * side * 0.8, dz = az / l * 0.6 + (ax / l) * side * 0.8, dl = Math.hypot(dx, dz) || 1;
    m.ax0 = m.x + dx / dl * 16; m.az0 = m.z + dz / dl * 16; m.ax1 = m.x; m.az1 = m.z; m.appearDur = 1.5 + rnd() * 0.4; m.noCollide = true; m.invulnT = m.appearDur;
    m.x = m.ax0; m.z = m.az0; m.yOff = 7; m.y = W.heightAt(m.ax1, m.az1);
  } else {
    // step out from behind a tree or rock: start hidden, walk out to the spawn spot
    const hs = hideSpot(m.x, m.z, m.r);
    m.ax1 = m.x; m.az1 = m.z;
    if (hs) { m.x = hs.x; m.z = hs.z; } else if (h) { const ax = m.x - h.x, az = m.z - h.z, l = Math.hypot(ax, az) || 1; const r = W.resolveCircle(m.x + ax / l * 3, m.z + az / l * 3, m.r); m.x = r.x; m.z = r.z; }
    m.appearDur = 1.6; m.y = W.heightAt(m.x, m.z); m.yaw = Math.atan2(m.ax1 - m.x, m.az1 - m.z);
  }
}
function updateAppear(m, dt) {
  const u = sat(m.stT / m.appearDur), W = G.world;
  if (m.appearType === 'rise') {
    m.yOff = -(m.h * (m.scale || 1)) * (1 - easeOut(u)); brake(m, dt);
    if (Math.random() < 0.3) fxDust(m.x, m.y, m.z, 1, { size: 0.3, col: [0.55, 0.5, 0.38] });
    if (u >= 1) { m.yOff = 0; fxDust(m.x, m.y, m.z, 6, { size: 0.3 }); finishAppear(m); }
  } else if (m.appearType === 'flyin') {
    const e = easeOut(u); m.x = lerp(m.ax0, m.ax1, e); m.z = lerp(m.az0, m.az1, e); m.yOff = 7 * (1 - e) * (1 - e); m.vx = m.vz = 0;
    m.yaw = Math.atan2(m.ax1 - m.ax0, m.az1 - m.az0); if (m.kind === 'bat') m.fly = m.def.hover;
    if (u >= 1) { m.yOff = 0; m.noCollide = false; const r = W.resolveCircle(m.x, m.z, m.r, {}, { flying: true, y: m.y + m.fly }); m.x = r.x; m.z = r.z; finishAppear(m); }
  } else {
    const d = steerTo(m, m.ax1, m.az1, 3.4, dt, { turn: 14 });
    if (d < 0.35 || m.stT > m.appearDur) finishAppear(m);
  }
}
function finishAppear(m) { m.yOff = 0; setSt(m, 'idle'); m.home = { x: m.x, z: m.z }; queueTip(m.kind); if (m.pendingAlert === undefined && heroOk() && heroDist(m) < 9) m.pendingAlert = 0.05 + rnd() * 0.25; }

/** Extra spawns per encounter id (density tuning on top of world.encounters' suggested mix). */
const EXTRA = { 0: [['slime', 1]], 2: [['slime', 2]], 3: [['goblin', 1]], 4: [['slime', 2]], 5: [['slime', 1]], 6: [['goblin', 1]], 7: [['goblin', 1]], 8: [['bat', 1]] };
const RANGED_K = new Set(['archer', 'imp', 'wisp']);
// Night (level 2): tints on top of the night light (cooler, a little lighter so silhouettes read), slimes use the
// glowing kit; bats and wisps are more common: every third slime or goblin of an encounter mix becomes a bat or a wisp
// (alternating), and every second encounter gets one more bat, fliers capped at half the encounter; only for mixes
// without fliers.
const NIGHT_TINT = { goblin: [0.86, 1.0, 1.08], archer: [0.95, 0.95, 1.15], imp: [1.1, 0.9, 1.0], bat: [1.05, 0.95, 1.25] };
export const NIGHT = { flierEvery: 3, extraBatEvery: 2, maxFlierShare: 0.5 };
export function nightMix(e) {
  // a mix that already has fliers (the level-2 layout weights its own) is kept as it is: a sword-only hero meeting
  // four hovering bats in the first meadow died there in a bot run
  if (e.boss || e.night === false || e.mix.some(([k]) => k === 'bat' || k === 'wisp')) return e.mix.slice();
  const out = [], fl = { bat: 0, wisp: 0 }; let g = 0, total = 0, fliers = 0;
  for (const [kind, n, o] of e.mix) {
    total += n; if (kind === 'bat' || kind === 'wisp') fliers += n;
    let keep = n;
    if (kind === 'slime' || kind === 'goblin') for (let i = 0; i < n; i++) if (++g % NIGHT.flierEvery === 0 && keep > 0) { keep--; const f = (g / NIGHT.flierEvery) % 2 ? 'bat' : 'wisp'; fl[f]++; fliers++; }
    if (keep > 0) out.push(o ? [kind, keep, o] : [kind, keep]);
  }
  if ((e.id % NIGHT.extraBatEvery) === 1 && !e.mix.some(([k]) => k === 'bat') && !fl.bat && (fliers + 1) <= Math.ceil((total + 1) * NIGHT.maxFlierShare)) { fl.bat++; total++; }
  for (const k of ['bat', 'wisp']) if (fl[k]) out.push([k, fl[k]]);
  return out;
}
/** Spawn one encounter (world.encounters entry): monsters ahead of the hero, spread inside the corridor. */
export function spawnEncounter(e) {
  ensureInit();
  if (e.done) return [];
  e.done = true; const W = G.world, out = [];
  const mix = G.level === 2 ? nightMix(e) : e.mix.concat(EXTRA[e.id] || []);
  let k = 0;
  for (const [kind, n, opts] of mix) {
    for (let i = 0; i < n; i++, k++) {
      let x, z;
      if (e.boss) { x = W.arena.x; z = W.arena.z; }
      else {
        const ranged = RANGED_K.has(kind), ds = ranged ? 2.5 + (k % 3) * 1.3 : -1 + (k % 3) * 1.1, p0 = W.roadAt(e.s + ds), hw = Math.max(1.5, (p0.hw || 4) - 1.3);
        const lat = (((k * 0.618 + e.id * 0.37) % 1) - 0.5) * 2 * hw, q = W.atS(e.s + ds, lat);
        x = q.x; z = q.z;
      }
      const r = W.resolveCircle(x, z, 0.6); x = r.x; z = r.z;
      const m = spawnMonster(kind, x, z, Object.assign({ enc: e.id }, opts || {}));
      out.push(m);
    }
  }
  bus.emit('encounter', { e, monsters: out });
  return out;
}

function updateEncounters() {
  const h = G.hero; if (!h || h.dead) return;
  for (const e of G.world.encounters) {
    if (e.done) continue;
    if (e.boss && G.world.arena && G.world.arena.room) continue;          // the boss comes with the sealed room (bossroom.js)
    const ds = e.s - G.world.sAt(h.x, h.z);
    if (ds < e.r && ds > -6 && dist2(h.x, h.z, e.x, e.z) < (e.r + 2) * (e.r + 2)) spawnEncounter(e);
  }
}

// ============================================================================================ step
let hitQ = new Set();
bus.on('hit', (e) => {
  if (!e || !e.m) return;
  hitQ.add(e.m);
  // direction of the blow for the pose recoil (kits-monsters recoil()): away from the hero, who deals every hit
  const h = G.hero, m = e.m; if (h) { const dx = m.x - h.x, dz = m.z - h.z, l = Math.hypot(dx, dz) || 1; m.rcx = dx / l; m.rcz = dz / l; }
});
bus.on('kill', (e) => { if (e && e.kind) MSTATS.killed[e.kind] = (MSTATS.killed[e.kind] || 0) + 1; });
// traits triggered by the hero's blade: imp ember skin (game.js burns the hero), wisp static charge, bats out of reach
bus.on('hit', (e) => {
  const m = e && e.m; if (!m || e.kind !== 'sword' || m.dead) return;
  if (m.kind === 'wisp' && !(m.staticT > 0)) { m.staticT = WISP_STATIC.charge; sfx('staticCharge', m.x, m.z); }
});
function onHurt(m) {
  if (m.boss || m.st === 'appear') return;
  if (!m.aware) { m.aware = true; m.pendingAlert = 0; for (const o of G.monsters) if (o !== m && !o.aware && o.enc === m.enc && !o.boss && o.st !== 'alert' && !(o.pendingAlert > 0)) o.pendingAlert = 0.1 + rnd() * 0.3; }
  releaseTokens(m); setSt(m, 'hurt'); m.hurtDur = m.kind === 'bat' ? 0.5 : 0.22;
  if (m.kind === 'bat') m.flyT = 1.0;                     // a stunned bat drops into sword reach for a moment
}
/** Surround slots for ground melee units that wait for a token. */
function meleeSlots() {
  const h = G.hero; if (!h) return;
  const ws = G.monsters.filter((m) => m.def.melee && !m.def.fly && m.aware && !m.token && m.st === 'engage' && !m.dead);
  if (ws.length < 2) { for (const m of ws) m.slotA = undefined; return; }
  const ang = ws.map((m) => Math.atan2(m.x - h.x, m.z - h.z)), out = surroundSlots(ang, 0.9);
  ws.forEach((m, i) => { m.slotA = out[i]; });
}
export function updateMonsters(dt) {
  ensureInit();
  updateEncounters(); updateTips(dt);
  if (FREEZE) return;
  meleeSlots();
  const W = G.world, h = G.hero;
  for (let i = G.monsters.length - 1; i >= 0; i--) {
    const m = G.monsters[i];
    if (m.dead) { TOKENS.drop(m.id, G.time); swapRemove(G.monsters, i); if (m.boss) { G.bossDefeated = true; MSTATS.bossPhases.push('dead'); bus.emit('bossPhase', { phase: 'dead', name: m.name }); } continue; }
    m.flash = Math.max(0, m.flash - dt * 2.4); m.flinch = Math.max(0, m.flinch - dt * 5); m.contactCd = Math.max(0, m.contactCd - dt);
    m.invulnT = Math.max(0, m.invulnT - dt);
    if (m.staticT > 0) {                                  // wisp static: telegraphed discharge after a sword hit
      m.staticT -= dt;
      if (m.staticT <= 0) {
        m.staticT = 0; const W = WISP_STATIC, y = m.y + (m.fly || 0) + 0.4;
        fxRing(m.x, m.y, m.z, 0.3, W.r, 0.18, [1.4, 1.7, 2.4], { width: 0.2 }); fxSparks(m.x, y, m.z, 12, [1.6, 1.9, 2.4], { speed: 5 }); sfx('staticZap', m.x, m.z);
        if (h && !h.dead && Math.hypot(h.x - m.x, h.z - m.z) < W.r + h.r) { const l = Math.hypot(h.x - m.x, h.z - m.z) || 1; if (damageHero(W.dmg, { from: m, knock: 4, dirX: (h.x - m.x) / l, dirZ: (h.z - m.z) / l, source: 'wispStatic' })) traitTip('static'); }
      }
    }
    // staff effects (game.js statusTick: burn ticks, slow, push; never on a boss, none stacking)
    if (statusTick(m, dt)) continue;
    if (hitQ.has(m)) { hitQ.delete(m); onHurt(m); }
    // a slowed monster also winds up and recovers slower (stT runs at 1 − slowK/2 outside 'engage'); bosses are never slowed
    m.stT += dt * (m.slowT > 0 && !m.boss && m.st !== 'engage' ? 1 - m.slowK * 0.5 : 1);
    if (m.st === 'appear') updateAppear(m, dt);
    else {
      if (!m.boss) sense(m, dt);
      if (m.st === 'alert') { brake(m, dt); if (h) faceTo(m, h.x, h.z, 10, dt); m.alertK = sat(m.stT / 0.5); if (m.def.fly) m.fly = damp(m.fly, m.def.hover, 4, dt); if (m.stT >= 0.5) becomeAware(m); }
      else if (m.st === 'hurt') { brake(m, dt, 6); if (m.def.fly) m.fly = damp(m.fly, m.kind === 'bat' ? 1.0 : m.def.hover, m.kind === 'bat' ? 8 : 4, dt); if (m.stT >= m.hurtDur) { m.aware = true; setSt(m, 'engage'); } }
      else if (m.def.update) { if (m.aware && m.st === 'idle' && !m.boss) setSt(m, 'engage'); m.def.update(m, dt); }
    }
    m.alert = m.st === 'alert' ? Math.max(0.01, 0.5 - m.stT) : 0;            // the HUD draws the pixel '!' while > 0 (hud.js)
    // knock-back decays; move; slide out of obstacles and stay inside the corridor (fliers ignore low obstacles)
    m.kx = damp(m.kx, 0, 7, dt); m.kz = damp(m.kz, 0, 7, dt);
    const px = m.x, pz = m.z;
    if (m.noCollide) { m.x += m.vx * dt; m.z += m.vz * dt; }
    else { const r = W.resolveCircle(m.x + (m.vx + m.kx + (m.pvx || 0)) * dt, m.z + (m.vz + m.kz + (m.pvz || 0)) * dt, m.r, {}, { flying: !!m.def.fly, y: (m.y || 0) + (m.fly || 0) }); m.x = r.x; m.z = r.z; }
    m.y = W.heightAt(m.x, m.z);
    // stride phase from distance travelled (stride match), speed blend for the walk cycle
    const sp = Math.hypot(m.x - px, m.z - pz) / Math.max(dt, 1e-5);
    m.speedK = damp(m.speedK, clamp(sp / Math.max(1, m.def.speed), 0, 1), 12, dt);
    m.phase += sp * dt * (PI / (m.boss ? 1.4 : 0.55));
    // contact damage (passive bodies like slimes)
    const cd = m.def.contact;
    if (cd && h && !h.dead && m.contactCd <= 0 && !m.def.fly && m.st !== 'appear') {
      const rr = m.r + h.r - 0.05;
      if (dist2(h.x, h.z, m.x, m.z) < rr * rr) { const d = Math.hypot(h.x - m.x, h.z - m.z) || 1; if (damageHero(cd * (m.big ? 1.5 : 1), { from: m, knock: 5, dirX: (h.x - m.x) / d, dirZ: (h.z - m.z) / d, source: m.kind })) m.contactCd = 0.8; }
    }
    if (!m.def.fly && !m.noCollide && W.insideObstacle(m.x, m.z, m.r * 0.5, null, 'move')) G.stats.monstersInsideObstacles++;
  }
  // soft separation so units don't stack (then the next resolve keeps them out of obstacles)
  const ms = G.monsters;
  for (let a = 0; a < ms.length; a++) for (let b = a + 1; b < ms.length; b++) {
    const A = ms[a], B = ms[b]; if (A.noCollide || B.noCollide || !!A.def.fly !== !!B.def.fly) continue;
    const dx = B.x - A.x, dz = B.z - A.z, rr = (A.r + B.r) * 0.9, d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-6) {
      const d = Math.sqrt(d2), push = (rr - d) * 0.5, wa = A.boss ? 0.1 : B.boss ? 1.9 : 1, wb = 2 - wa;
      A.x -= dx / d * push * wa; A.z -= dz / d * push * wa; B.x += dx / d * push * wb; B.z += dz / d * push * wb;
      for (const U of [A, B]) if (!U.def.fly) { const r = W.resolveCircle(U.x, U.z, U.r); U.x = r.x; U.z = r.z; }
    }
  }
  updateShockwaves(dt); updateBrambles(dt);
  MSTATS.maxMelee = Math.max(MSTATS.maxMelee, TOKENS.active('melee')); MSTATS.maxRanged = Math.max(MSTATS.maxRanged, TOKENS.active('ranged'));
}

// ============================================================================================ draw
export function drawMonsters() {
  ensureInit();
  for (const m of G.monsters) if (!m.dead) poseMonster(m.kind, m);
  drawMarkers();
}
const RED = [2.4, 0.35, 0.2];
/** A 3D '!' (kits-monsters drawAlert) besides the HUD's pixel '!' (m.alert); off: the HUD one is crisper at pixel size. */
export let ALERT3D = false;
export function setAlert3D(v) { ALERT3D = !!v; }
function drawMarkers() {
  const W = G.world;
  for (const m of G.monsters) {
    if (m.dead) continue;
    if (ALERT3D && m.st === 'alert') drawAlert(m.x, m.y + (m.fly || 0) + m.h * (m.scale || 1) + 0.25, m.z, m.alertK || 0);
    if (m.kind === 'archer' && m.st === 'aim') {
      // aim line from the bow toward the aim point, cut at the first obstacle (the cover visibly takes it)
      const y0 = m.y + 1.25, x0 = m.x + Math.sin(m.yaw) * 0.45, z0 = m.z + Math.cos(m.yaw) * 0.45, dx = m.aimX - x0, dz = m.aimZ - z0, l = Math.hypot(dx, dz) || 1;
      const L = Math.min(16, l + 3), x1 = x0 + dx / l * L, z1 = z0 + dz / l * L, y1 = y0 + (m.aimY - y0) / l * L;
      const hit = W.segmentBlocked(x0, z0, x1, z1, 0.05, (y0 + y1) / 2), f = hit ? hit.f : 1;
      const locked = m.stT >= 0.42, k = locked ? (Math.floor(G.time * 24) % 2 ? 1.6 : 0.9) : 0.35 + 0.6 * sat(m.stT / 0.42);
      drawLine(x0, y0, z0, lerp(x0, x1, f), lerp(y0, y1, f), lerp(z0, z1, f), locked ? 0.06 : 0.035, [RED[0] * k, RED[1] * k, RED[2] * k]);
    }
    if (m.kind === 'bat' && m.st === 'tele' && m.stT >= 0.4) {
      // the locked dive line on the ground
      const k = Math.floor(G.time * 20) % 2 ? 1.2 : 0.6;
      drawLine(m.x, m.y + 0.06, m.z, m.dx, W.heightAt(m.dx, m.dz) + 0.06, m.dz, 0.06, [RED[0] * k * 0.6, RED[1] * k, RED[2] * k]);
    }
    if (m.warden && !m.dead && (m.flash || 0) > 0.18 - 2.4 * 0.034) drawRing(m.x, m.y, m.z, m.r * 1.05, [2.2, 2.0, 1.5], { width: 0.08, fill: 0.7, yAt: W.heightAt, lift: 0.08 });   // hit rim (L2)
    if (m.kind === 'golem' && m.st === 'slamWind') {
      const u = sat(m.stT / 1.2), R = lerp(6.5, 1.7, u * u * (3 - 2 * u)), k = 0.5 + 1.2 * u + (u > 0.8 ? (Math.floor(G.time * 22) % 2) * 0.8 : 0);
      drawRing(m.cx, m.cy, m.cz, R, [RED[0] * k, (0.6 + 0.4 * u) * k * 0.5, RED[2] * k], { width: 0.16, yAt: W.heightAt });
      drawRing(m.cx, m.cy, m.cz, 2.3, [1.2 * k, 0.3 * k, 0.15 * k], { width: 0.08, fill: 0.4, yAt: W.heightAt });     // the impact zone
    }
  }
  for (const w of SHOCK) {
    if (w.t < 0) continue;
    const fade = 1 - sat((w.R - w.max + 2) / 2);
    drawRing(w.x, w.y, w.z, w.R, null, { shard: 0.55 * fade + 0.1, width: 0.3, yAt: W.heightAt, lift: 0 });
    drawRing(w.x, w.y, w.z, w.R, [1.3 * fade, 0.55 * fade, 0.2 * fade], { width: w.band * 1.2, thick: 0.02, fill: 0.8, yAt: W.heightAt, lift: 0.03 });
  }
  for (const p of G.projectiles) if (p.kind === 'golemBoulder' && !p.blocked && !p.grounded) {
    p.spin = (p.spin || 0) + 0.12;
    // the thorn pod swells and blinks as it falls (round 2, L2)
    const sw = p.pod ? 0.95 * (1 + 0.3 * sat(-(p.vy || 0) / 12)) : 0.95, bl = p.pod && (p.vy || 0) < 0 && Math.floor(G.time * 14) % 2 ? 0.4 : 0;
    (p.pod ? MK.wPod : MK.golRock).put(xf(MS[38], null, p.x, p.y, p.z, p.spin, p.spin * 0.7, 0, sw, sw, sw), bl, null);
  }
  drawBrambles();
}

export function resetMonstersOnRespawn() {
  // brief §4: killed monsters stay dead; living ones go back to where they spawned and calm down; summons vanish
  SHOCK.length = 0; BRAMBLES.length = 0;
  for (let i = G.monsters.length - 1; i >= 0; i--) {
    const m = G.monsters[i];
    if (m.summoned) { m.dead = true; m.noDrops = true; continue; }
    releaseTokens(m);
    if (m.boss) m.hpAtDeath = m.hp;
    m.x = m.home.x; m.z = m.home.z; m.vx = m.vz = m.kx = m.kz = 0; m.hp = m.maxHp; m.aware = false; m.pendingAlert = undefined; setSt(m, 'idle'); m.yOff = 0; m.noCollide = false;
    m.burn = null; m.slowT = 0; m.pushT = 0; m.pvx = m.pvz = 0;
    if (m.def.fly) m.fly = m.def.hover;
    if (m.boss) {
      // round 2b: the golem keeps its damage (heals at most 15 %), keeps its phase and summons done, and waits at home;
      // it skips the long intro when the hero comes back (m.woken). bossroom.js (respawn, after this) takes it out of
      // the world until the hero is back inside the room.
      if (m.phaseN > 0) { m.hp = Math.min(m.maxHp, m.hpAtDeath + 0.15 * m.maxHp); m.woken = true; } else { m.phaseN = 0; m.summon2 = false; }
      setSt(m, 'dormant'); m.throwTarget = null; m.invulnT = 1e9; m.rageK = 0; m.atkCd = 1.2; m.next = 'slam'; G.boss = null;
    }
  }
}
bus.on('respawn', resetMonstersOnRespawn);
// the guardian falls: its summons crumble with it
bus.on('kill', (e) => {
  if (!e.m || !e.m.boss) return;
  hitStop('finisher'); addTrauma(1); fxLight(e.x, e.m.y + 2, e.z, 0xffb070, 14, 14, 0.8);
  for (let k = 0; k < 4; k++) fxDust(e.x + (rnd() - 0.5) * 3, e.m.y, e.z + (rnd() - 0.5) * 3, 8, { size: 0.8, speed: 3 });
  for (const m of G.monsters) if (m.summoned && !m.dead) { m.noDrops = true; killMonster(m, {}); }
  SHOCK.length = 0; for (const b of BRAMBLES) b.t = Math.max(b.t, BRAMBLE.life - BRAMBLE.wither);
});

// ============================================================================================ checks, reels, debug
export function monsterCounts() {
  const byKind = {}; for (const m of G.monsters) if (!m.dead) byKind[m.kind] = (byKind[m.kind] || 0) + 1;
  const b = G.boss;
  return {
    total: G.monsters.length, byKind, spawned: { ...MSTATS.spawned }, killed: { ...MSTATS.killed },
    ai: { maxMelee: MSTATS.maxMelee, maxRanged: MSTATS.maxRanged, attacks: MSTATS.attacks, untelegraphed: MSTATS.untelegraphed, alerts: MSTATS.alerts },
    boss: { phases: MSTATS.bossPhases.slice(), hp: b ? Math.round(b.hp) : null, shockwaves: MSTATS.shockwaves, ringHits: MSTATS.ringHits, ringDodged: MSTATS.ringDodged, boulders: MSTATS.boulders },
    blocked: { ...MSTATS.blocked }, tips: MSTATS.tips.slice(), placeholders: G.monsters.filter((m) => m.placeholder).length,
  };
}
/**
 * Dodge advice for scripted runs (reels): { dx, dz, roll } or null. Shockwave rings: roll toward the centre when the
 * band is 1.4–2.4 u away (the roll's i-frames cover the crossing); slam telegraph: step out of the impact zone;
 * incoming boulder: roll sideways.
 */
export function threatHint(h) {
  if (!h || h.dead) return null;
  // round 2b: leave the slam zone during the telegraph (before any ring advice): walk out, roll out if it lands in
  // < 0.4 s
  for (const m of G.monsters) if (m.boss && !m.dead && m.st === 'slamWind') {
    const dx = h.x - m.cx, dz = h.z - m.cz, d = Math.hypot(dx, dz), left = 1.2 - m.stT;
    if (d < 3.6) return { dx: d > 0.05 ? dx : Math.sin(m.yaw + 1.6), dz: d > 0.05 ? dz : Math.cos(m.yaw + 1.6), roll: d < 2.9 && left < 0.4 };
  }
  for (const w of SHOCK) {
    if (w.t < 0 || w.hit) continue;
    const dx = w.x - h.x, dz = w.z - h.z, dH = Math.hypot(dx, dz), gap = dH - w.R;
    if (gap > 0 && gap < 2.4) return gap < 1.75 ? { dx, dz, roll: true } : { dx: 0, dz: 0, roll: false, wait: true };
  }
  for (const m of G.monsters) if (m.boss && m.st === 'slamWind') {
    const dx = h.x - m.cx, dz = h.z - m.cz, d = Math.hypot(dx, dz);
    if (d < 3.4) return { dx, dz, roll: d < 2.6 && m.stT > 0.95 };
  }
  for (const p of G.projectiles) if (p.kind === 'golemBoulder' && !p.blocked && !p.grounded) {
    const rx = h.x - p.x, rz = h.z - p.z, vx = p.vx, vz = p.vz, v2 = vx * vx + vz * vz || 1, tt = (rx * vx + rz * vz) / v2;
    if (tt > 0 && tt < 0.45) { const cx = rx - vx * tt, cz = rz - vz * tt; if (Math.hypot(cx, cz) < 1.4) { const l = Math.hypot(vx, vz) || 1, s = (cx * -vz + cz * vx) >= 0 ? 1 : -1; return { dx: -vz / l * s, dz: vx / l * s, roll: true }; } }
  }
  // bramble patch (Moss Warden): walk out of a growing or live patch the short way
  for (const b of BRAMBLES) {
    if (b.t > BRAMBLE.life - 0.3) continue;
    const dx = h.x - b.x, dz = h.z - b.z, d = Math.hypot(dx, dz);
    if (d < BRAMBLE.r + h.r + 0.25) return { dx: d > 0.05 ? dx : 1, dz: d > 0.05 ? dz : 0, roll: false };
  }
  return null;
}
export const SHOCKWAVES = SHOCK;
/** Level change (main.js): every monster, ring and bramble goes; tokens are handed back; the boss state resets. */
export function resetMonstersForLevel() {
  for (const m of G.monsters) TOKENS.drop(m.id, G.time);
  G.monsters.length = 0; SHOCK.length = 0; BRAMBLES.length = 0; hitQ.clear(); tipQ.length = 0;
  G.boss = null; G.bossDefeated = false; G.gateWarned = false;
}
export const brambleInfo = () => ({ live: BRAMBLES.length, spawned: MSTATS.brambles || 0, hits: MSTATS.brambleHits || 0, dodged: MSTATS.brambleDodged || 0 });
try {
  window.__mon = {
    MSTATS, SHOCK, TOKENS, MONSTERS, spawn: (k, x, z, o) => spawnMonster(k, x, z, o), counts: monsterCounts,
    freeze(v = true) { FREEZE = v; }, setSt(m, st, t = 0) { m.st = st; m.stT = t; }, shock: spawnShock, throwBoulder, BRAMBLES, bramble: spawnBramble,
  };
} catch (e) { /* no window in tests */ }
