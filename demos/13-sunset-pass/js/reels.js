// Scripted runs (?reel=<name>) that drive the REAL input path: keys through inputKey, aim through inputPointer at the
// projected screen position, attacks through inputButton (scenewright-gameplay systems.md: "test scripts that move the character
// directly pass while the controls are broken"). Results in __check().gameplay.reel.
//   walk — a bot walks the road from the current checkpoint to the temple gate, fighting with keys 1–3 (that slot
//          toward the facing, soft aim assist; the mouse only when the 8-way facing cannot point within 20°). Skill
//          orbs are taken with F by a simple rule: keep the sword, fill the free slots with skills the next section's
//          monsters are not resistant to, never take one that would push the sword out (FIFO).
//          `&forceSkills=fire,ice,wind` fills the slots with those skills first and keeps them (staff-only run, e.g.
//          with `&cp=3` for the boss): the bot then kites at spell range, casts between the golem's attacks, walks out
//          of boulder landings and bat dives while casting and rolls only when walking is too late.
//   fifo — takes 5 skills with F at the prompt and asserts the FIFO order, the prompt data, the active-slot rule, that
//          walking over an orb does not take it, that keys 1–3 fire without changing the active slot, the 25 s orb
//          life (blink in the last 5 s), and that coins, power and potions are still collected by touch
import { G, bus, dist2 } from './state.js';
import { inputKey, inputPointer, inputButton, spawnPickup, selectSlot, gainSkill, SKILLS, WEAK, ASSIST } from './game.js';
import { worldToScreen } from './render.js';
import { SKILL_REELS, trapAssist } from './reels-skills.js';
import { MONSTER_REELS, dodgeStep } from './reels-monsters.js';
import { SHOCKWAVES } from './monsters.js';

const SQ = Math.SQRT1_2;
const held = new Set();
function setKeys(want) {
  for (const k of [...held]) if (!want.has(k)) { inputKey(k, false); held.delete(k); }
  for (const k of want) if (!held.has(k)) { inputKey(k, true); held.add(k); }
}
/** Hold the WASD keys whose camera-relative direction best matches the world direction (dx, dz). */
function steer(dx, dz, thr = 0.38) {
  const l = Math.hypot(dx, dz); const want = new Set();
  if (l > 1e-3) {
    dx /= l; dz /= l; const up = -(dx + dz) * SQ, right = (dx - dz) * SQ;
    if (up > thr) want.add('KeyW'); if (up < -thr) want.add('KeyS'); if (right > thr) want.add('KeyD'); if (right < -thr) want.add('KeyA');
  }
  setKeys(want);
}
const _s = {};
function aimAt(x, y, z) { worldToScreen(x, y, z, _s); inputPointer(_s.x, _s.y); }
function tap(code) { inputKey(code, true); inputKey(code, false); }
/** Keys 1–3 held by a bot (kept apart from the WASD set, so setKeys never releases them). */
const digits = new Set(), wantD = new Set();
function holdDigit(slot, on) { const c = 'Digit' + (slot + 1); if (on) wantD.add(c); else wantD.delete(c); }
function releaseDigits() { wantD.clear(); }
/** Applied once at the end of each bot step: a held key stays down across steps (hold = repeat, not a mash). */
function syncDigits() { for (const c of [...digits]) if (!wantD.has(c)) { inputKey(c, false); digits.delete(c); } for (const c of wantD) if (!digits.has(c)) { inputKey(c, true); digits.add(c); } }
/** 8-way facing the WASD keys give toward (dx, dz), and how far (rad) it is from that direction. */
function facing8(dx, dz) { const a = Math.atan2(dx, dz), q = Math.round((a - Math.PI / 4) / (Math.PI / 4)) * (Math.PI / 4) + Math.PI / 4; let e = Math.abs(a - q); if (e > Math.PI) e = 2 * Math.PI - e; return { x: Math.sin(q), z: Math.cos(q), err: e }; }

/** Skill orbs are taken with F (round 2), so touching one no longer costs the sword: nothing to step round. */
function unwantedSkill() { return false; }
/** Monster kinds of the next encounters ahead (the next section), with counts. */
function nextKinds(n = 3) {
  const W = G.world, t = W.roadT(G.hero.x, G.hero.z), out = {};
  const ahead = W.encounters.filter((e) => !e.done && e.t > t - 0.01).sort((a, b) => a.t - b.t).slice(0, n);
  for (const e of ahead) for (const [k, c] of e.mix) out[k] = (out[k] || 0) + c;
  for (const m of G.monsters) if (!m.dead) out[m.kind] = (out[m.kind] || 0) + 1;
  return out;
}
function skillScore(id, kinds) { let s = 0, n = 0; for (const [k, c] of Object.entries(kinds)) { const w = WEAK[k] || {}; s += c * (w[id] !== undefined ? w[id] : 1); n += c; } return n ? s / n : 1; }
/** Bot rule for an orb at the prompt: keep the sword plus the best two by weakness for the next section. */
function wantSkill(pp, forced) {
  if (forced || !pp || pp.dup) return false;
  const kinds = nextKinds();
  if (!pp.replacesId) return skillScore(pp.id, kinds) >= 0.9;                 // a free slot: take it unless the next monsters resist it
  if (pp.replacesId === 'sword') return false;                                 // FIFO would push the sword out
  return skillScore(pp.id, kinds) > skillScore(pp.replacesId, kinds) + 0.05;
}
/** Steering with a push away from unwanted skill pickups lying on the way (they are collected by touch). */
function steerClear(dx, dz, thr, forced) {
  const h = G.hero; let l = Math.hypot(dx, dz);
  if (l < 1e-3) {                                   // standing still: still step off a pickup that landed close
    let px = 0, pz = 0; for (const p of G.pickups) { if (!unwantedSkill(p, forced)) continue; const rx = h.x - p.x, rz = h.z - p.z, d = Math.hypot(rx, rz); if (d < 1.8 && d > 1e-3) { px += rx / d; pz += rz / d; } }
    steer(px, pz); return;
  }
  dx /= l; dz /= l;
  for (const p of G.pickups) {
    if (!unwantedSkill(p, forced)) continue;
    const rx = h.x - p.x, rz = h.z - p.z, d = Math.hypot(rx, rz); if (d > 2.6 || d < 1e-3) continue;
    const w = (2.6 - d) / 2.6 * 3, side = (rx * dz - rz * dx) >= 0 ? 1 : -1;      // push out and round the side we are on
    const ox = dx, oz = dz; dx = ox + (rx / d) * w + oz * side * w * 0.6; dz = oz + (rz / d) * w - ox * side * w * 0.6;
  }
  steer(dx, dz, thr);
}

/**
 * While fighting the bot moves wherever its target is, so it can step into a trap the road-walking assist never sees.
 * → { dx, dz, roll } leading out of the nearest trap zone the hero stands in (log sweep, a spike plate that is not
 * idle, a vent band that is warning or burning), or null. Rolling is safe in any trap (the whole roll dodges).
 */
function trapZoneEscape(h, tgt) {
  for (const t of G.traps) {
    const s = t.slot; if (t.kind === 'boulders' || dist2(h.x, h.z, s.x, s.z) > 100) continue;
    if (t.kind === 'log') {
      const dx = h.x - s.x, dz = h.z - s.z, along = dx * s.axisX + dz * s.axisZ, lat = dx * t.nx + dz * t.nz, reach = t.Lr * Math.sin(s.amp || 1) + 0.9;
      // the log about to sweep through the hero: roll on toward the target (a rolling hero passes under it); walking
      // back out only to walk in again made the bot pace in front of a goblin waiting on the far side
      const gap = along - t.Lr * Math.sin(t.theta);
      if (Math.abs(lat) < 3.1 && Math.abs(along) < reach && Math.abs(gap) < 1.4 && tgt) { const l = Math.hypot(tgt.x - h.x, tgt.z - h.z) || 1; return { dx: (tgt.x - h.x) / l, dz: (tgt.z - h.z) / l, roll: true }; }
    } else if (t.kind === 'spikes') {
      if (t.state === 'idle' && s.period - t.u > 0.7) continue;
      const c = Math.cos(s.rot), sn = Math.sin(s.rot), dx = h.x - s.x, dz = h.z - s.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      if (Math.abs(lx) < s.w / 2 + 0.6 && Math.abs(lz) < s.d / 2 + 0.6) { const l = Math.hypot(dx, dz) || 1; return { dx: dx / l, dz: dz / l, roll: t.state === 'active' }; }
    } else if (t.kind === 'fire') {
      if (t.state === 'idle' && s.every - 0.7 - t.u > 0.5) continue;
      const dx = h.x - s.x, dz = h.z - s.z, al = Math.max(0, Math.min(s.length, dx * s.dirX + dz * s.dirZ)), px = h.x - (s.x + s.dirX * al), pz = h.z - (s.z + s.dirZ * al), d = Math.hypot(px, pz);
      if (d < 1.4) { const l = d || 1; return { dx: d > 0.05 ? px / l : -s.dirZ, dz: d > 0.05 ? pz / l : s.dirX, roll: t.state === 'active' }; }
    }
  }
  return null;
}

/** Last word on steering: if the held keys walk into an unwanted skill pickup, bend the walk round it. */
function guardPickups(forced) {
  const h = G.hero; let dx = 0, dz = 0;
  if (held.has('KeyW')) { dx -= SQ; dz -= SQ; } if (held.has('KeyS')) { dx += SQ; dz += SQ; } if (held.has('KeyD')) { dx += SQ; dz -= SQ; } if (held.has('KeyA')) { dx -= SQ; dz += SQ; }
  if (!dx && !dz) return;
  const near = G.pickups.some((p) => { if (!unwantedSkill(p, forced)) return false; const rx = p.x - h.x, rz = p.z - h.z, d = Math.hypot(rx, rz); return d < 2.4 && (rx * dx + rz * dz) > 0; });
  if (near) steerClear(dx, dz, 0.38, forced);
}

/**
 * Staff tactics (no sword, no bow): kite at spell range, cast between attacks, dodge by walking while casting.
 * Returns true when it owned the step. Rules learnt from staff-only runs that died in the golem's phase 2:
 *  - the golem only slams a hero closer than 8 u, and its rings die out ~11.7 u from it: kite at 10–12.5 u;
 *  - start a cast in the safe part of its cycle (right after a throw or a slam, or while it walks), never while a
 *    ring is coming;
 *  - a boulder lands where the hero was going (half lead): while casting, walk away from the marked landing point;
 *    roll only when it lands within 0.4 s and walking cannot clear it (a roll cancels the cast);
 *  - a bat dive is a straight line locked 0.15 s before it starts: walk sideways off the line.
 */
function staffStep(h, st, tgt, button, forced) {
  const W = G.world, casting = h.state === 'cast';
  // the spell the target is weakest to (weakness table; the golem's stone skin: ice), ties → fire, ice, whirlwind
  const foe = G.monsters.find((m) => m.boss && !m.dead && m.st !== 'dormant') || tgt, wk = (foe && WEAK[foe.kind]) || {};
  const pref = ['fire', 'ice', 'wind'].filter((id) => G.slots.includes(id)).sort((a, b) => (wk[b] ?? 1) - (wk[a] ?? 1))[0];

  const golem = G.monsters.find((m) => m.boss && !m.dead && m.st !== 'dormant');
  const T = golem || tgt; if (!T) return false;
  // 1) what is coming: boulder landing points, bat dive lines, the slam point
  const lands = [], dives = [];
  let rollNow = false;
  for (const p of G.projectiles) if (p.kind === 'golemBoulder' && !p.blocked && !p.grounded && !p.dead) {
    const g = 18, gy = W.heightAt(p.x, p.z) + 0.6, a = -0.5 * g, b = p.vy, c = p.y - gy, disc = b * b - 4 * a * c;
    const tl = disc > 0 ? (-b - Math.sqrt(disc)) / (2 * a) : 0.3;           // ballistic arc down to the ground
    const lx = p.x + p.vx * tl, lz = p.z + p.vz * tl, dl = Math.hypot(h.x - lx, h.z - lz); lands.push([lx, lz, tl]);
    if (tl < 0.35 && dl < 1.9 && (2.0 - dl) / (casting ? 2.08 : 5.2) > tl && h.rollCd <= 0) rollNow = true;   // walking cannot clear it
  }
  if (golem && golem.st === 'throwWind' && golem.throwTarget && golem.stT > 0.5) lands.push([golem.throwTarget.x, golem.throwTarget.z, 1]);
  const castT = casting && h.cast ? h.cast.t : 0;
  for (const m of G.monsters) if (m.kind === 'bat' && !m.dead && ((m.st === 'tele' && m.stT > 0.2) || m.st === 'dive')) {
    const ddx = m.st === 'dive' ? m.ddx : (m.dx - m.x), ddz = m.st === 'dive' ? m.ddz : (m.dz - m.z), l = Math.hypot(ddx, ddz) || 1;
    dives.push([m.x, m.z, ddx / l, ddz / l]);
    // a dive about to arrive on the hero's line: roll through it (i-frames; the bat hits once per dive). A hit would
    // cancel the cast anyway; a dive that will pass beside the hero is left to the sideways walk below.
    if (m.st === 'dive' && !m.hitDone && h.rollCd <= 0) {
      const rx = h.x - m.x, rz = h.z - m.z, along = (rx * ddx + rz * ddz) / l, lat = Math.abs(-rx * ddz + rz * ddx) / l;
      if (along > 0 && along < 2.2 && lat < (casting ? 0.55 : 1.1) && castT < 1.2) rollNow = true;
    }
  }
  const slamAt = golem && golem.st === 'slamWind' ? [golem.cx, golem.cz] : null;
  // a slam wind-up with the hero inside its ring reach: a young cast is not worth the rings, roll away and run
  if (slamAt && casting && castT < 1.5 && h.rollCd <= 0 && Math.hypot(h.x - slamAt[0], h.z - slamAt[1]) < 10) rollNow = true;
  // 2) movement: score the 8 key directions (and standing still) two units ahead
  // the golem slams only a hero closer than 8 u when its next attack is the slam (slam and throw alternate): keep
  // well outside that ring then, and a little closer before a throw (pillars and walls box the court in)
  const slamNext = golem && golem.next === 'slam' && (golem.st === 'idle' || golem.st === 'walk' || golem.st === 'throw');
  const lo = golem ? (slamNext ? 9.5 : 8.5) : 6.5, hi = golem ? 12.5 : 10, mid = (lo + hi) / 2;
  let best = null, bs = -1e9;
  for (let k = -1; k < 8; k++) {
    const ux = k < 0 ? 0 : Math.sin(k * Math.PI / 4), uz = k < 0 ? 0 : Math.cos(k * Math.PI / 4);
    const reach = casting ? 1.2 : 2.2, px = h.x + ux * reach, pz = h.z + uz * reach;
    const ex = W.excess(px, pz);
    if (k >= 0 && (ex > -0.5 || W.insideObstacle(px, pz, h.r + 0.25, null, 'move'))) continue;
    const dg = Math.hypot(px - T.x, pz - T.z);
    let sc = -Math.abs(dg - mid) * (dg < lo ? (slamNext ? 3 : 1.6) : 0.6) + Math.min(-ex, 4) * 0.35;
    if (st.lastU) sc += 0.5 * (ux * st.lastU[0] + uz * st.lastU[1]);
    for (const [lx, lz] of lands) { const dl = Math.hypot(px - lx, pz - lz); if (dl < 2.6) sc -= (2.6 - dl) * 4; }
    // a bat winding up locks the hero's spot 0.15 s before it dives: be moving across its line by then
    for (const m of G.monsters) if (m.kind === 'bat' && !m.dead && m.st === 'tele') { const bx = h.x - m.x, bz = h.z - m.z, bl = Math.hypot(bx, bz) || 1; if (k < 0) sc -= 2.5; else sc -= Math.abs(ux * bx + uz * bz) / bl * 2.5; }
    for (const [bx, bz, ddx, ddz] of dives) { const rx = px - bx, rz = pz - bz, along = rx * ddx + rz * ddz, lat = Math.abs(-rx * ddz + rz * ddx); if (along > -0.5 && along < 9 && lat < 1.9) sc -= (1.9 - lat) * 8; }
    if (W.arena && golem) { const da = Math.hypot(px - W.arena.x, pz - W.arena.z); if (da > W.arena.r) sc -= (da - W.arena.r) * 3; }   // stay in the court
    if (slamAt) { const ds = Math.hypot(px - slamAt[0], pz - slamAt[1]); if (ds < 12) sc -= (12 - ds) * 0.8; }
    for (const m of G.monsters) if (!m.dead && !m.boss && m.aware) { const dm = Math.hypot(px - m.x, pz - m.z); if (dm < 2.5) sc -= (2.5 - dm) * 1.2; }
    if (sc > bs) { bs = sc; best = [ux, uz]; }
  }
  if (best && (best[0] || best[1])) { steerClear(best[0], best[1], 0.38, forced); st.lastU = best; } else { steer(0, 0); st.lastU = null; }
  if (rollNow && h.state !== 'roll') { tap('Space'); st.staffRolls = (st.staffRolls || 0) + 1; }
  // 3) aim and cast: a close bat first when the golem is far, else the golem (small lead on its walk)
  // aim: summoned bats first while the golem is far (three of them diving in turn cancel every cast), else the golem.
  // A bat winding up a dive climbs above the spell's flight height, so only hovering, climbing or diving bats count.
  let aimT = T;
  if (golem) {
    let bd = 6.5 * 6.5;
    if (Math.hypot(golem.x - h.x, golem.z - h.z) > 8.5) for (const m of G.monsters) if (m.kind === 'bat' && !m.dead && m.aware && m.st !== 'tele' && m.st !== 'appear') { const d2 = dist2(m.x, m.z, h.x, h.z); if (d2 < bd && W.lineOfSight(h.x, h.z, m.x, m.z, h.y + 1.15)) { bd = d2; aimT = m; } }
  } else if (tgt) aimT = tgt;
  const ad = Math.hypot(aimT.x - h.x, aimT.z - h.z), lead = ad / 13, lk = aimT === golem ? 0.6 : 1.0;      // spell speed 13 u/s
  aimAt(aimT.x + (aimT.vx || 0) * lead * lk, h.y + 0.6, aimT.z + (aimT.vz || 0) * lead * lk);
  const free = h.state === 'idle' || h.state === 'run';
  // rings still to come (a delayed phase-2 ring counts) or a slam about to make them, while the hero is within their reach
  const ringComing = SHOCKWAVES.some((w) => { if (w.hit) return false; const r = Math.hypot(h.x - w.x, h.z - w.z); return r - w.R > -0.3 && r < w.max + 1.0; })
    || (golem && (golem.st === 'slamWind' || golem.st === 'slam') && Math.hypot(h.x - golem.cx, h.z - golem.cz) < 11.6);
  // start in the safe part of the golem's cycle: right after a throw, after a slam once its rings are past, while it
  // walks, or with time left on its cooldown
  const safeCycle = !golem || ['throw', 'slamRec', 'walk', 'roar'].includes(golem.st) || (golem.st === 'idle' && golem.atkCd > 0.25) || (golem.st === 'throwWind' && golem.stT < 0.15);
  const los = W.lineOfSight(h.x, h.z, aimT.x, aimT.z, h.y + 1.15);
  const go = free && !rollNow && !ringComing && safeCycle && los && ad < 20 && !slamAt;
  // cast with the spell's key (facing turned onto the target for one step; the mouse when 8-way cannot point there)
  button(false);
  if (go && !st.castHeld && pref) { st.fireAt(G.slots.indexOf(pref), aimT, false); st.casts = (st.casts || 0) + 1; }
  st.castHeld = go;
  return true;
}

function walkReel() {
  const st = { name: 'walk', status: 'running', log: [], t: 0, lastProg: 0, lastProgT: 0, stuck: 0, fights: 0 };
  const forced = (G.params.forceSkills || '').split(',').map((s) => s.trim()).filter((s) => SKILLS[s]);
  let swingHold = false;
  const button = (v) => { if (v !== swingHold) { inputButton(v); swingHold = v; } };
  st.keyShots = 0; st.mouseShots = 0; st.taken = []; st.skipped = 0;
  /** Fire slot `sl` at the target with its key when the facing can point at it within the assist cone; else click. */
  const fireAt = (sl, tgt, hold) => {
    const h = G.hero, f8 = facing8(tgt.x - h.x, tgt.z - h.z);
    if (f8.err < ASSIST.cone * 0.95) {
      const fd = Math.abs(Math.atan2(h.facing.x, h.facing.z) - Math.atan2(f8.x, f8.z));
      if (fd > 0.05 && fd < 2 * Math.PI - 0.05) steer(f8.x, f8.z, 0.3);          // one step toward it turns the facing
      if (hold) holdDigit(sl, true); else { tap('Digit' + (sl + 1)); }
      st.keyShots++; return 'key';
    }
    releaseDigits(); if (G.activeSlot !== sl) selectSlot(sl); aimAt(tgt.x, h.y + 0.6, tgt.z);
    if (hold) button(true); else { inputButton(true); inputButton(false); }
    st.mouseShots++; return 'mouse';
  };
  st.fireAt = fireAt;
  st.update = (dt) => {
    if (st.status !== 'running') return;
    st.t += dt;
    const h = G.hero, W = G.world; if (!h) return;
    if (!st.init) { st.init = true; if (forced.length) { for (const id of forced) gainSkill(id); st.log.push(`forced slots ${G.slots.join(',')}`); } }
    if (G.boss && !st.bossT0 && G.boss.st !== 'dormant') st.bossT0 = st.t;
    if (G.phase === 'win') { st.status = 'pass'; st.result = { time: +(G.time).toFixed(1), coins: G.coins, deaths: G.deaths, kills: G.stats.kills, bossTime: st.bossT0 ? +(st.bossEnd - st.bossT0).toFixed(1) : null, slots: G.slots.join(','), casts: st.casts || 0, keyShots: st.keyShots, mouseShots: st.mouseShots, taken: st.taken.join(','), skipped: st.skipped }; setKeys(new Set()); inputButton(false); releaseDigits(); return; }
    if (G.bossDefeated && !st.bossEnd) st.bossEnd = st.t;
    if (st.t > 600) { st.status = 'fail'; st.log.push(`timeout at roadT ${W.roadT(h.x, h.z).toFixed(3)}`); setKeys(new Set()); return; }
    if (h.dead) { setKeys(new Set()); inputButton(false); swingHold = false; return; }
    // skill orb at the prompt: F by the rule (wantSkill), once per orb
    const pp = G.pickPrompt;
    if (pp && pp.p !== st.lastOrb) { st.lastOrb = pp.p; if (wantSkill(pp, forced.length > 0)) { const was = G.slots.join(); tap('KeyF'); st.taken.push(pp.id); st.log.push(`took ${pp.id} (${was} → ${G.slots.join()})`); } else st.skipped++; }
    // staff tactics when no blade or bow is left, and all through a forced staff run (even if a drop landed on the hero)
    const staffOnly = (!G.slots.includes('sword') && !G.slots.includes('bow')) || (forced.length > 0 && G.slots.some((id) => SKILLS[id].weapon === 'staff'));
    // nearest threat
    let tgt = null, td = 1e9;
    for (const m of G.monsters) { if (m.dead || !m.aware) continue; const d = dist2(m.x, m.z, h.x, h.z); if (d < td) { td = d; tgt = m; } }
    // in the golem's court: the golem, unless a summon in reach can be hit now (hovering bats are out of sword reach)
    { const gol = G.monsters.find((m) => m.boss && !m.dead && m.aware);
      if (gol && tgt && !tgt.boss && !(td < 3.2 * 3.2 && (tgt.kind !== 'bat' || tgt.st === 'dive' || tgt.st === 'hurt' || !G.slots.includes('sword')))) { tgt = gol; td = dist2(gol.x, gol.z, h.x, h.z); } }
    const prog = W.roadT(h.x, h.z);
    const mustClear = prog > W.goal.t - 0.06 && !G.bossDefeated;      // the gate stays shut until the guardian falls
    const golemUp = G.monsters.some((m) => m.boss && !m.dead && m.st !== 'dormant');
    if (staffOnly && (golemUp || (tgt && td < 13 * 13))) {
      // shockwave rings. Walking outward makes a band close at 1.3 u/s instead of 6.5, so near the end of its reach
      // (10.5 u) it dies before it arrives: escape that way when the outside is clear. Otherwise roll inward through
      // it EARLY (band 2.6 u away: the crossing still falls inside the i-frames) and walk outward again: a phase-2
      // ring follows 0.55 s behind, and a late roll carries the hero into it while the roll is still cooling down.
      let ring = null, rg = 1e9;
      for (const w of SHOCKWAVES) { if (w.t < 0 || w.hit) continue; const r = Math.hypot(h.x - w.x, h.z - w.z), gap = r - w.R; if (gap > -0.1 && gap < 3.4 && r < w.max + 0.9 && gap < rg) { rg = gap; ring = w; } }
      if (ring) {
        button(false);
        const ox = h.x - ring.x, oz = h.z - ring.z, r = Math.hypot(ox, oz) || 1, v = h.state === 'cast' ? 2.08 : 5.2;
        const clear = W.excess(h.x + ox / r * 2, h.z + oz / r * 2) < -0.5 && !W.insideObstacle(h.x + ox / r * 1.5, h.z + oz / r * 1.5, h.r + 0.2, null, 'move');
        const escape = clear && r + v * (rg / (6.5 - v)) > ring.max + 0.7;
        if (!escape && rg < 2.6 && h.rollCd <= 0 && h.state !== 'roll') { steer(-ox, -oz); tap('Space'); }
        else if (h.state !== 'roll') steer(ox, oz);
        return;
      }
      const ta = trapAssist();                                   // a rolling boulder lane still comes first
      if (ta && ta.dir) { button(false); steer(ta.dir[0], ta.dir[1], 0.3); if (ta.roll && h.state !== 'roll') tap('Space'); return; }
      if (staffStep(h, st, tgt, button, forced.length > 0)) { st.fights++; st.lastProgT = st.t; st.progT = st.t; return; }
    }
    if (dodgeStep(h, steer, tap)) { button(false); return; }   // shockwave rings, slam zone, boulders (monsters.js threatHint)
    // weapon for this target: the sword when held, else the bow, else the best staff spell by weakness
    const pickSlot = (m) => {
      // a hovering bat is out of sword reach: arrows or a whirlwind when held
      if (m && m.kind === 'bat' && m.st !== 'dive' && m.st !== 'hurt') { for (const id of ['bow', 'wind', 'ice', 'fire']) if (G.slots.includes(id)) return G.slots.indexOf(id); }
      if (m && m.kind === 'wisp') { for (const id of ['wind', 'ice', 'fire', 'bow']) if (G.slots.includes(id)) return G.slots.indexOf(id); }   // static: keep the blade off wisps
      if (G.slots.includes('sword')) return G.slots.indexOf('sword');
      if (G.slots.includes('bow')) return G.slots.indexOf('bow');
      let bi = 0, bs = -1; G.slots.forEach((id, i) => { const w = (m && WEAK[m.kind]) || {}, sc = w[id] !== undefined ? w[id] : 1; if (sc > bs) { bs = sc; bi = i; } }); return bi;
    };
    const wp = tgt ? W.waypoint(h.x, h.z, tgt.x, tgt.z, h.r) : null;
    const go = (dx, dz, thr = 0.38) => steerClear(dx, dz, thr, forced.length > 0);
    let tz = tgt && td < 11 * 11 ? trapZoneEscape(h, tgt) : null;
    if (tz) { st.tzT = (st.tzT || 0) + dt; if (st.tzT > 2.5) tz = null; } else st.tzT = 0;          // never loop out of a fight for good
    if (tz) { button(false); steer(tz.dx, tz.dz, 0.3); if (tz.roll && h.state !== 'roll' && h.rollCd <= 0) tap('Space'); aimAt(tgt.x, h.y + 0.6, tgt.z); return; }
    // a struck wisp's static charge (2 u, 0.45 s): step out, roll if late
    { const w = G.monsters.find((m) => m.staticT > 0 && !m.dead && dist2(m.x, m.z, h.x, h.z) < 2.9 * 2.9);
      if (w) { button(false); steer(h.x - w.x, h.z - w.z, 0.3); if (w.staticT < 0.2 && h.state !== 'roll' && h.rollCd <= 0) tap('Space'); return; } }
    // fliers (bats, wisps) hover out at 11–14 u and never close in: shoot them from there when a ranged skill is held,
    // else the bot waits for them forever (round 3: a stall between the twin vents of level 1)
    const flier = tgt && (tgt.kind === 'bat' || tgt.kind === 'wisp'), ranged = G.slots.some((id) => id !== 'sword');
    const inReach = td < 11 * 11 || (flier && ranged && td < 14.5 * 14.5);
    if (tgt && (inReach || mustClear) && wp.direct) {
      const d = Math.sqrt(td), dx = tgt.x - h.x, dz = tgt.z - h.z;
      aimAt(tgt.x, h.y + 0.6, tgt.z);
      const sl = pickSlot(tgt), act = G.slots[sl];
      if (act === 'sword') {
        if (d > 1.2 + tgt.r) go(dx, dz); else steer(-dx, -dz, 0.95);       // close in, then hold position
        // key 1–3 held while in reach: swings toward the facing, the assist turns them onto the target
        // (the golem: the mouse, so turning the facing never pulls the hero back into its slam zone)
        if (tgt.boss) {
          // no swing while a ring is about to arrive (a combo's 0.6 s recovery would leave the roll late), as the boss reel
          const ringNear = SHOCKWAVES.some((w) => { if (w.t < 0 || w.hit) return false; const g = Math.hypot(w.x - h.x, w.z - h.z) - w.R; return g > 0 && g < 4.5; });
          if (G.activeSlot !== sl) selectSlot(sl); button(d < 1.75 + tgt.r && !ringNear && !(tgt.st === 'slamWind' && tgt.stT > 0.5));
        }
        else if (d < 1.75 + tgt.r) { button(false); fireAt(sl, tgt, true); } else button(false);
      } else {
        // no sword left (FIFO): keep a shooting distance and fire whenever the hero is free (bow shots, staff casts)
        const keep = tgt.kind === 'bat' ? 3 : act === 'bow' ? 6.5 : 8;          // bats circle close: stand and shoot
        if (d > keep + 1.5) go(dx, dz); else if (d < keep - 2.5) go(-dx, -dz); else setKeys(new Set());
        const free = h.state === 'idle' || h.state === 'run';
        if (swingHold) button(false);
        if (free && d < keep + 4) fireAt(sl, tgt, false);
      }
      if (h.hp < 40 && h.state !== 'roll' && Math.random() < 0.02) tap('Space');
      st.fights++; st.progT = st.t;
    } else {
      button(false);
      // pickups close to the road are worth a detour
      let pk = null, pd = 1e9; for (const p of G.pickups) { if (p.kind === 'skill' && (p === st.lastOrb || !wantSkill({ id: p.skill, dup: G.slots.includes(p.skill), replacesId: G.slots.length >= 3 ? G.slots[0] : null }, forced.length > 0))) continue; const d = dist2(p.x, p.z, h.x, h.z); if (d < pd && d < 36) { pd = d; pk = p; } }   // a wanted orb is worth a detour
      const ahead = W.roadAtT(Math.min(1, prog + 4 / W.road.length));
      const pw = pk ? W.waypoint(h.x, h.z, pk.x, pk.z, h.r) : null;
      const gx = pk && pw.direct ? pk.x : ahead.x, gz = pk && pw.direct ? pk.z : ahead.z;
      if (prog > W.goal.t - 0.01) { go(W.goal.tx, W.goal.tz); aimAt(h.x + W.goal.tx * 3, h.y, h.z + W.goal.tz * 3); }
      else { go(gx - h.x, gz - h.z); aimAt(gx, h.y + 0.6, gz); }
    }
    // traps (reels-skills.js): wait for a safe gap at spikes, vents and the log; sidestep or roll past boulders
    const ta = trapAssist();
    // stall breaker (round 3): a trap wait that has made no road progress for 6 s rolls forward through the next
    // window (a roll is trap-proof for its whole length); progress here is the real road position, not the wait
    if (prog > (st.progMax || 0) + 0.002) { st.progMax = prog; st.progT = st.t; }
    if (st.progT === undefined) st.progT = st.t;
    if (ta && ta.stop && st.t - st.progT > 6 && h.state !== 'roll' && h.rollCd <= 0 && !h.dead) {
      const ah = W.roadAtT(Math.min(1, prog + 3 / W.road.length)); steer(ah.x - h.x, ah.z - h.z, 0.3); tap('Space');
      st.breaks = (st.breaks || 0) + 1; st.log.push(`stall breaker: rolled on at ${prog.toFixed(3)}`); st.progT = st.t - 4;   // next try in 2 s
    }
    else if (ta && ta.stop) { setKeys(new Set()); st.lastProgT = st.t; }
    else if (ta && ta.dir) { steer(ta.dir[0], ta.dir[1], 0.3); if (ta.roll && h.state !== 'roll') tap('Space'); st.lastProgT = st.t; }
    // stuck detection: roll toward the road if no progress for 4 s
    if (prog > st.lastProg + 0.002) { st.lastProg = prog; st.lastProgT = st.t; st.detour = 0; }
    else if (st.t - st.lastProgT > 1.5 && !st.detour) { st.detour = (st.stuck++ % 2 ? -1 : 1) * 1.1; st.detourT = st.t; }
    if (st.detour && st.t - st.detourT < 1.0) {                 // blocked: try a steering offset (loop-input.md §5)
      const ah = W.roadAtT(Math.min(1, prog + 4 / W.road.length)), a = Math.atan2(ah.x - h.x, ah.z - h.z) + st.detour; steer(Math.sin(a), Math.cos(a));
    } else if (st.detour && st.t - st.detourT >= 1.0) st.detour = 0;
    else if (st.t - st.lastProgT > 6) { st.stuck++; tap('Space'); st.lastProgT = st.t; st.log.push(`stuck at ${prog.toFixed(3)}`); }
    if (!(ta && ta.dir)) guardPickups(forced.length > 0);
  };
  const inner = st.update;
  st.update = (dt) => { wantD.clear(); inner(dt); syncDigits(); };
  return st;
}

function fifoReel() {
  const st = { name: 'fifo', status: 'running', log: [], t: 0, result: {} };
  // [skill, expected slots after F, expected active id after, key to press after (optional), expected prompt {slot, replacesId, dup}]
  const plan = [
    ['bow', ['sword', 'bow'], 'sword', null, { slot: 1, replacesId: null, dup: false }],
    ['fire', ['sword', 'bow', 'fire'], 'sword', 'KeyE', { slot: 2, replacesId: null, dup: false }],
    ['ice', ['bow', 'fire', 'ice'], 'bow', 'KeyE', { slot: 2, replacesId: 'sword', dup: false }],      // sword (oldest) leaves; bow stays active
    ['wind', ['fire', 'ice', 'wind'], 'fire', null, { slot: 2, replacesId: 'bow', dup: false }],       // bow leaves; active fire stays
    ['fire', ['fire', 'ice', 'wind'], 'fire', null, { slot: 0, replacesId: null, dup: true }],         // duplicate: +3 coins, no reorder
    ['bow', ['ice', 'wind', 'bow'], 'bow', null, { slot: 2, replacesId: 'fire', dup: false }],         // the active one (fire) leaves → the new skill becomes active
  ];
  let maxLen = 0;
  const check = (cond, msg) => { if (!cond) { st.status = 'fail'; st.log.push('FAIL ' + msg); } else st.log.push('ok ' + msg); return cond; };
  const gen = (function* () {
    const h = G.hero, fx = -SQ, fz = -SQ;
    check(G.slots.join() === 'sword', `start slots ${G.slots.join()}`);
    // 1) walking over an orb does not take it
    let p = spawnPickup('skill', h.x + fx * 2.4, h.z + fz * 2.4, { skill: 'ice', vx: 0, vz: 0, vy: 0.5 });
    yield 0.5;
    for (let k = 0; k < 120 && Math.hypot(p.x - G.hero.x, p.z - G.hero.z) > 0.25; k++) { steer(p.x - G.hero.x, p.z - G.hero.z, 0.3); yield 1 / 120; }
    setKeys(new Set()); yield 0.3;
    check(G.pickups.includes(p) && G.slots.join() === 'sword', `walking over a skill orb does not take it (slots ${G.slots.join()})`);
    check(!!G.pickPrompt && G.pickPrompt.id === 'ice', `prompt shows over the orb: ${JSON.stringify(G.pickPrompt && { id: G.pickPrompt.id, slot: G.pickPrompt.slot, replacesId: G.pickPrompt.replacesId })}`);
    // walk away: prompt clears beyond 1.6 u
    for (let k = 0; k < 120 && Math.hypot(p.x - G.hero.x, p.z - G.hero.z) < 2.2; k++) { steer(G.hero.x - p.x, G.hero.z - p.z, 0.3); yield 1 / 120; }
    setKeys(new Set()); yield 0.1;
    check(!G.pickPrompt, `prompt clears at ${Math.hypot(p.x - G.hero.x, p.z - G.hero.z).toFixed(2)} u`);
    G.pickups.splice(G.pickups.indexOf(p), 1);
    // 2) the FIFO plan, each orb taken with F at the prompt
    for (let i = 0; i < plan.length; i++) {
      const [id, slots, active, key, want] = plan[i];
      const coins0 = G.coins;
      p = spawnPickup('skill', G.hero.x + fx * 1.1, G.hero.z + fz * 1.1, { skill: id, vx: 0, vz: 0, vy: 0.5 });
      yield 0.6;
      const pp = G.pickPrompt;
      check(pp && pp.id === id && pp.slot === want.slot && pp.replacesId === want.replacesId && pp.dup === want.dup,
        `prompt for ${id}: ${JSON.stringify(pp && { slot: pp.slot, replacesId: pp.replacesId, replacesName: pp.replacesName, dup: pp.dup })} (want ${JSON.stringify(want)})`);
      tap('KeyF'); yield 0.05; maxLen = Math.max(maxLen, G.slots.length);
      check(!G.pickups.includes(p), `F takes the ${id} orb`);
      check(G.slots.join() === slots.join(), `after ${id}: slots ${G.slots.join()} (want ${slots.join()})`);
      check(G.slots[G.activeSlot] === active, `after ${id}: active ${G.slots[G.activeSlot]} (want ${active})`);
      if (want.dup) check(G.coins === coins0 + 3, `duplicate gives +3 coins (${G.coins - coins0})`);
      if (key) { const before = G.slots[G.activeSlot]; tap(key); st.log.push(`pressed ${key}: active ${before} → ${G.slots[G.activeSlot]}`); check(G.slots[G.activeSlot] === G.slots[(G.slots.indexOf(before) + 1) % G.slots.length], `${key} cycles to the next slot`); }
      if (i === 1) {
        // keys 1–3 fire their slot and do not change the active slot
        const a0 = G.activeSlot, s0 = G.stats.swings; tap('Digit1'); yield 0.45;
        check(G.activeSlot === a0 && G.stats.swings === s0 + 1, `Digit1 fires slot 1 (swings +${G.stats.swings - s0}) and the active slot stays ${G.slots[G.activeSlot]}`);
      }
      yield 0.3;
    }
    check(maxLen <= 3, `max slots ${maxLen}`);
    // 3) orb life: 25 s, blinking in the last 5 s
    p = spawnPickup('skill', G.hero.x + 5, G.hero.z + 5, { skill: 'sword', vx: 0, vz: 0, vy: 0.5 });
    yield 19.5; check(G.pickups.includes(p) && !p.blink, `orb still there at ${p.t.toFixed(1)} s, not blinking`);
    yield 1.0; check(G.pickups.includes(p) && p.blink, `orb blinks at ${p.t.toFixed(1)} s (left ${p.left.toFixed(1)} s)`);
    yield 4.7; check(!G.pickups.includes(p), `orb gone after 25 s`);
    // 4) coins, power and potions are still collected by touch
    G.hero.hp = 50; const c0 = G.coins, pw0 = G.power;
    for (const [k, o] of [['coin', 0.6], ['power', 1.2], ['potion', 1.8]]) spawnPickup(k, G.hero.x + fx * o, G.hero.z + fz * o, { vx: 0, vz: 0, vy: 0.5 });
    yield 0.6;
    for (let k = 0; k < 160; k++) { steer(fx, fz, 0.3); yield 1 / 120; }
    setKeys(new Set()); yield 0.3;
    check(G.coins === c0 + 1 && G.power === pw0 + 1 && G.hero.hp > 80, `touch collects coin (+${G.coins - c0}), power (${pw0} → ${G.power}) and potion (hp ${Math.round(G.hero.hp)})`);
    st.result = { slots: G.slots.slice(), maxLen };
  })();
  let wait = 0;
  st.update = (dt) => {
    st.t += dt;
    if (st.status !== 'running') return;
    if (wait > 0) { wait -= dt; if (wait > 0) return; }
    const r = gen.next();
    if (r.done) { setKeys(new Set()); if (st.status === 'running') st.status = 'pass'; return; }
    wait = r.value || 0;
  };
  return st;
}

export const REELS = { walk: walkReel, fifo: fifoReel, ...SKILL_REELS, ...MONSTER_REELS };
// hooks for reels-l2.js (level 2 walk, campaign): the walk bot itself, and a release of every key the bots hold (a
// level change clears the input, so the bot's own record of held keys must be cleared with it)
export { walkReel, steer as botSteer, tap as botTap };
export function resetBotInput() { setKeys(new Set()); releaseDigits(); syncDigits(); inputButton(false); }
export function startReel(name) {
  const f = REELS[name]; if (!f) { console.warn(`unknown reel "${name}" (known: ${Object.keys(REELS).join(', ')})`); return null; }
  return f();
}
