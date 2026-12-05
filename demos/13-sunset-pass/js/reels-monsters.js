// Monster reels (?reel=boss) and the shared dodge step, through the REAL input path (inputKey / inputPointer /
// inputButton), like reels.js.
//   boss — start with ?cp=3: walk to the temple court, wake the stone golem, fight it with the sword, roll THROUGH the
//          shockwave rings (threatHint), step out of the slam zone, roll aside from boulders; pass = the golem dies,
//          the gate is crossed and at least one ring was crossed during a roll without damage.
//   bossroom — (both levels; starts at the last checkpoint) the sealed boss room (bossroom.js, user notes 2026-11-27):
//          from outside the bot fires spells into the room (no boss, nothing hit), walks in (the gates close the moment it
//          is 1 u inside, the boss rises), tries to walk out and to shoot out, takes an arrow and a high lob fired in
//          from outside (all stopped), fights a while, then dies on purpose (god off, takes hits): the gates open, the
//          boss leaves keeping its damage (≤ 15 % healed), its summons vanish; spells into the room do nothing; it walks
//          in again (the boss comes back with that HP), wins (the gates sink) and walks to the goal. Asserts the
//          gameplay checks bossBeforeEntry, bossOutsideRoom, shotsThroughBarrier, heroLeftRoomDuringFight = 0.
import { G, bus, dist2 } from './state.js';
import { inputKey, inputPointer, inputButton, selectSlot, gainSkill, damageHero } from './game.js';
import { spawnProjectile } from './projectiles.js';
import { worldToScreen } from './render.js';
import { threatHint, MSTATS, SHOCKWAVES } from './monsters.js';

const SQ = Math.SQRT1_2;
const held = new Set();
function setKeys(want) {
  for (const k of [...held]) if (!want.has(k)) { inputKey(k, false); held.delete(k); }
  for (const k of want) if (!held.has(k)) { inputKey(k, true); held.add(k); }
}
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

/**
 * One dodge step for any bot: returns true when a threat took over the steering this step. `steerFn` and `tapFn` are
 * the calling reel's own helpers (so held keys stay consistent inside that reel).
 */
export function dodgeStep(h, steerFn, tapFn) {
  const th = threatHint(h); if (!th) return false;
  if (th.wait) { steerFn(0, 0); return true; }
  steerFn(th.dx, th.dz);
  if (th.roll && h.state !== 'roll' && h.rollCd <= 0) tapFn('Space');
  return true;
}
/** A shockwave band is within `r` units outside the hero (stop swinging so the roll is not delayed by a swing). */
function ringClose(h, r = 4.5) { return SHOCKWAVES.some((w) => { if (w.t < 0 || w.hit) return false; const g = Math.hypot(w.x - h.x, w.z - h.z) - w.R; return g > 0 && g < r; }); }

function bossReel() {
  const st = { name: 'boss', status: 'running', log: [], t: 0 };
  let swing = false;
  const button = (v) => { if (v !== swing) { inputButton(v); swing = v; } };
  const release = () => { setKeys(new Set()); button(false); };
  const result = () => ({ time: +st.t.toFixed(1), deaths: G.deaths, hp: G.hero ? Math.round(G.hero.hp) : 0, ringDodged: MSTATS.ringDodged, ringHits: MSTATS.ringHits, shockwaves: MSTATS.shockwaves, boulders: MSTATS.boulders, bouldersBlocked: MSTATS.blocked.golemBoulder || 0, phases: MSTATS.bossPhases.join(',') });
  st.update = (dt) => {
    st.t += dt;
    const h = G.hero, W = G.world; if (!h) return;
    if (st.t === dt && G.checkpoint < 3) st.log.push('note: start the boss reel with ?cp=3');
    if (G.phase === 'win') {
      st.result = result(); st.status = G.bossDefeated && MSTATS.ringDodged >= 1 ? 'pass' : 'fail';
      if (st.status === 'fail') st.log.push(`FAIL bossDefeated ${G.bossDefeated} ringDodged ${MSTATS.ringDodged}`);
      release(); return;
    }
    if (st.t > 420) { st.status = 'fail'; st.result = result(); st.log.push('FAIL timeout'); release(); return; }
    if (h.dead) { release(); return; }
    if (G.slots.includes('sword') && G.slots[G.activeSlot] !== 'sword') selectSlot(G.slots.indexOf('sword'));
    const golem = G.monsters.find((m) => m.boss && !m.dead);
    if (golem) aimAt(golem.x, h.y + 0.6, golem.z);
    if (dodgeStep(h, steer, tap)) { button(false); return; }
    if (G.bossDefeated) { button(false); const g = W.goal; steer(g.x + g.tx * 3 - h.x, g.z + g.tz * 3 - h.z); aimAt(g.x, g.y, g.z); return; }
    if (!golem || golem.st === 'dormant' || golem.st === 'wake') {
      button(false); const a = W.arena; if (dist2(h.x, h.z, a.x, a.z) > 7 * 7) steer(a.x - h.x, a.z - h.z); else steer(0, 0);
      if (!golem) { const ahead = W.roadAtT(Math.min(1, W.roadT(h.x, h.z) + 0.02)); steer(ahead.x - h.x, ahead.z - h.z); }
      return;
    }
    // close bats first (summons), else the golem; never swing while a ring is about to arrive
    let tgt = golem, td = dist2(h.x, h.z, golem.x, golem.z);
    for (const m of G.monsters) if (!m.dead && !m.boss && m.aware && m.st !== 'appear') { const d = dist2(h.x, h.z, m.x, m.z); if (d < 3.2 * 3.2 && d < td) { tgt = m; td = d; } }
    const d = Math.sqrt(td), dx = tgt.x - h.x, dz = tgt.z - h.z;
    aimAt(tgt.x, h.y + 0.6, tgt.z);
    if (d > 1.3 + tgt.r) steer(dx, dz); else steer(0, 0);
    button(d < 1.8 + tgt.r && !ringClose(h));
  };
  return st;
}

/** One step of the sword fight of the boss reel: close bats first, else the boss; no swing while a ring comes. */
function swordFight(h, golem, button) {
  if (dodgeStep(h, steer, tap)) { button(false); return; }
  let tgt = golem, td = dist2(h.x, h.z, golem.x, golem.z);
  for (const m of G.monsters) if (!m.dead && !m.boss && m.aware && m.st !== 'appear') { const d = dist2(h.x, h.z, m.x, m.z); if (d < 3.2 * 3.2 && d < td) { tgt = m; td = d; } }
  const d = Math.sqrt(td);
  aimAt(tgt.x, h.y + 0.6, tgt.z);
  if (d > 1.3 + tgt.r) steer(tgt.x - h.x, tgt.z - h.z); else steer(0, 0);
  button(d < 1.8 + tgt.r && !ringClose(h));
}
function bossRoomReel() {
  const st = { name: 'bossroom', status: 'running', log: [], t: 0, result: {}, fails: 0 };
  const check = st.check = (c, msg) => { if (c) st.log.push('ok ' + msg); else { st.fails++; st.log.push('FAIL ' + msg); } return c; };
  let swing = false;
  const button = (v) => { if (v !== swing) { inputButton(v); swing = v; } };
  const release = () => { setKeys(new Set()); button(false); };
  const BR = G.bossRoom, S = G.stats, res = st.result;
  const tips = [], blocks = [], hitLog = []; bus.on('hit', (e) => { if (e && e.m) hitLog.push(`${e.m.kind}${e.m.boss ? '(boss)' : ''}:${e.kind}@${G.time.toFixed(1)} in ${BR.inside(e.m.x, e.m.z)}`); }); bus.on('tip', (e) => { if (e && e.key) tips.push(e.key); }); bus.on('block', (e) => blocks.push({ owner: e.p.owner, kind: e.o && e.o.kind }));
  const boss = () => G.monsters.find((m) => m.boss && !m.dead);
  const SQ2 = Math.SQRT1_2, abOf = (x, z) => [-(x + z) * SQ2, (x - z) * SQ2];
  const room = () => BR.room;
  const castAt = (x, z) => { aimAt(x, G.hero.y + 0.6, z); inputButton(true); inputButton(false); };
  const sel = (id) => { if (G.slots.includes(id)) selectSlot(G.slots.indexOf(id)); };
  const invariants = () => ({ bossBeforeEntry: S.bossBeforeEntry, bossOutsideRoom: S.bossOutsideRoom, shotsThroughBarrier: S.shotsThroughBarrier, heroLeftRoomDuringFight: S.heroLeftRoomDuringFight, statusStacked: S.statusStacked, bossStatusApplied: S.bossStatusApplied, heroOutsideCorridor: S.heroOutsideCorridor, monstersInsideObstacles: S.monstersInsideObstacles, projectilesThroughObstacles: S.projectilesThroughObstacles });
  const gen = (function* () {
    yield { until: () => !!G.bossRoom.room && G.bossRoom.W === G.world, max: 2, name: 'room init' };
    const W = G.world, h = G.hero, r = room();
    if (!check(!!r && !BR.disabled, `boss room present (${r ? r.style : 'none'})`)) return;
    // staging: last checkpoint, every other encounter done, three skills (sword, fire, ice)
    const cp = W.checkpoints[W.checkpoints.length - 1];
    for (const c of W.checkpoints) c.lit = true; G.checkpoint = cp.i;
    for (const e of W.encounters) if (!e.boss) e.done = true;
    for (const m of G.monsters) if (!m.boss) { m.dead = true; m.noDrops = true; }
    for (const id of ['fire', 'ice']) gainSkill(id);
    const out = W.at(r.a0 - 2.5, 0), aIn = W.at((r.a0 + r.a1) / 2, 0), A = W.arena;
    { const q = W.resolveCircle(out.x, out.z, h.r); h.x = q.x; h.z = q.z; h.y = W.heightAt(h.x, h.z); h.vx = h.vz = 0; }
    G.flags.god = true; yield 0.5;
    // 1) outside: spells into the room do nothing, no boss
    const hits0 = S.hits; let casts = 0;
    sel('fire'); for (let k = 0; k < 4; k++) { castAt(A.x, A.z); casts++; yield 1.0; } sel('ice'); castAt(A.x, A.z); casts++; yield 2.0;
    check(!boss() && BR.state === 'open' && !BR.sealed && S.hits === hits0 && BR.inside(h.x, h.z) === false, `outside: ${casts} spells into the room, boss present ${!!boss()}, hits +${S.hits - hits0}, gates ${BR.state}`);
    // 2) walk in: sealed the moment the hero is 1 u inside
    let sealedAt = null;
    for (let k = 0; k < 600 && !BR.sealed; k++) { steer(aIn.x - h.x, aIn.z - h.z); yield 1 / 120; }
    if (BR.sealed) sealedAt = abOf(h.x, h.z)[0] - r.a0;
    res.sealedAt = sealedAt !== null ? +sealedAt.toFixed(2) : null;
    check(sealedAt !== null && sealedAt >= 0.98 && sealedAt < 1.3 && !!boss() && tips.includes('bossroom:sealed'), `gates close at ${res.sealedAt} u inside, boss spawned ${!!boss()}, tip "${tips.includes('bossroom:sealed') ? 'The way out is sealed.' : 'none'}"`);
    for (let k = 0; k < 90; k++) { steer(aIn.x - h.x, aIn.z - h.z); yield 1 / 120; }
    // 3) the gates hold: walk back out, shoot out, an arrow and a high lob fired in from outside
    { const g0 = r.gates.find((g) => g.side === 'in'), [gx, gz] = [g0.cx, g0.cz];
      for (let k = 0; k < 200; k++) { steer(gx - h.x, gz - h.z); yield 1 / 120; }
      check(BR.inside(h.x, h.z) && abOf(h.x, h.z)[0] > r.a0, `walking out: hero stays inside (a ${(abOf(h.x, h.z)[0] - r.a0).toFixed(2)} u past the gate line)`);
      release(); const b0 = blocks.length; sel('fire'); const o = W.at(r.a0 - 6, 0); castAt(o.x, o.z); yield 1.6;
      check(blocks.slice(b0).some((b) => b.owner === 'hero' && b.kind === 'bossGate'), `a spell fired out hits the gate (${blocks.slice(b0).map((b) => b.kind).join(',') || 'none'})`);
      const bb0 = S.barrierBlocks || 0, b1 = blocks.length, src = W.at(r.a0 - 5, 0), dx = h.x - src.x, dz = h.z - src.z, l = Math.hypot(dx, dz) || 1;
      const pa = spawnProjectile({ kind: 'enemyArrow', owner: 'enemy', x: src.x, y: Math.max(W.heightAt(src.x, src.z), h.y) + 1.2, z: src.z, dirX: dx / l, dirZ: dz / l, speed: 17, dmg: 9, r: 0.12, range: 30, life: 3 });
      // a lob high over the gate (no flat-shot cover rule once it climbs): only the room's edge can stop it
      const pb = spawnProjectile({ kind: 'enemyArrow', owner: 'enemy', x: src.x, y: Math.max(W.heightAt(src.x, src.z), h.y) + 7, z: src.z, dirX: dx / l, dirZ: dz / l, speed: 10, vy: 4, dropAfter: 0, gravity: 18, dmg: 9, r: 0.12, range: 30, life: 3 });
      yield 1.0;
      const reached = pa.hitSet.has(h) || pb.hitSet.has(h) || (!pb.blocked && G.projectiles.includes(pb) && BR.inside(pb.x, pb.z));
      const eb = blocks.slice(b1).filter((b) => b.owner === 'enemy').map((b) => b.kind);
      check(!reached && eb.length >= 1 && !BR.inside(pa.x, pa.z) && (S.barrierBlocks || 0) > bb0, `fired in from outside: arrow stopped outside (by ${eb.join(',') || 'nothing'}), high lob stopped at the room's edge (edge blocks +${(S.barrierBlocks || 0) - bb0}), reached the hero ${reached}; arrow ${pa.blocked ? 'blocked' : pa.grounded ? 'grounded' : G.projectiles.includes(pa) ? 'flying' : 'gone'} at a ${(abOf(pa.x, pa.z)[0] - r.a0).toFixed(2)} b ${abOf(pa.x, pa.z)[1].toFixed(2)} y ${pa.y.toFixed(2)} from src ground ${W.heightAt(src.x, src.z).toFixed(2)}`); }
    // 4) fight a while, then die on purpose
    yield { until: () => { const b = boss(); return b && b.st !== 'wake' && b.st !== 'dormant'; }, max: 4 };
    sel('sword');
    for (let k = 0; k < 120 * 10; k++) { const b = boss(); if (!b) break; swordFight(h, b, button); yield 1 / 120; }
    const bm = boss(), hpD = bm ? bm.hp : 0, maxHp = bm ? bm.maxHp : 1; res.bossHpBeforeDeath = Math.round(hpD);
    check(bm && hpD < maxHp, `fight 1: boss at ${Math.round(hpD)} / ${maxHp}`);
    G.flags.god = false; h.hp = Math.min(h.hp, 8); release();
    for (let k = 0; k < 120 * 25 && !h.dead; k++) { const b = boss(); if (b) { steer(b.x - h.x, b.z - h.z); aimAt(b.x, h.y, b.z); } yield 1 / 120; }
    if (!h.dead) { h.hurtT = 0; h.state = 'idle'; damageHero(999, { source: 'test' }); st.log.push('note: forced the death after 25 s'); }
    const hpAtDeath = boss() ? boss().hp : hpD;
    release(); yield 0.05;
    check(h.dead && !BR.sealed && (BR.state === 'opening' || BR.state === 'open'), `hero died: gates ${BR.state} (sealed ${BR.sealed})`);
    yield { until: () => G.phase === 'play' && !h.dead, max: 6, name: 'respawn' }; yield 0.2;
    const stash = BR.stash;
    check(!boss() && !G.boss && !G.monsters.some((m) => m.summoned && !m.dead) && BR.state === 'open' && !BR.sealed && !!stash, `after the respawn: boss out of the world (${!boss()}), summons gone, gates ${BR.state}, hero outside ${!BR.inside(h.x, h.z)}`);
    res.hpKept = stash ? { atDeath: Math.round(hpAtDeath), now: Math.round(stash.hp), max: maxHp } : null;
    check(stash && stash.hp >= hpAtDeath - 0.01 && stash.hp <= hpAtDeath + 0.15 * maxHp + 0.01, `boss keeps its damage: ${res.hpKept && res.hpKept.atDeath} at the death → ${res.hpKept && res.hpKept.now} (≤ +15 %)`);
    // outside again: spells into the room do nothing
    { const hits1 = S.hits; release(); sel('fire'); for (let k = 0; k < 2; k++) { castAt(A.x, A.z); yield 1.1; } yield 1.5;
      check(!boss() && S.hits === hits1 && S.bossBeforeEntry === 0, `outside after the death: spells hit nothing (+${S.hits - hits1}${S.hits > hits1 ? ': ' + hitLog.slice(-(S.hits - hits1)).join(' ') : ''}), no boss, bossBeforeEntry ${S.bossBeforeEntry}`); }
    // 5) re-enter: the boss comes back with the HP it kept
    G.flags.god = true; G.power = 3;
    for (let k = 0; k < 900 && !BR.sealed; k++) { steer(aIn.x - h.x, aIn.z - h.z); yield 1 / 120; }
    const b2 = boss(); check(BR.sealed && b2 === stash && Math.abs(b2.hp - (res.hpKept ? res.hpKept.now : 0)) < 1, `re-entry: gates closed, the same boss back at ${b2 ? Math.round(b2.hp) : '-'} HP (kept ${res.hpKept && res.hpKept.now}; hero a ${(abOf(h.x, h.z)[0] - r.a0).toFixed(2)} from the gate line, b ${abOf(h.x, h.z)[1].toFixed(2)}, state ${h.state}, room ${BR.state}, phase ${G.phase})`);
    yield { until: () => { const b = boss(); return b && b.st !== 'wake' && b.st !== 'dormant'; }, max: 4 };
    // 6) win, the gates sink
    sel('sword');
    for (let k = 0; k < 120 * 240 && !G.bossDefeated; k++) { const b = boss(); if (!b) { yield 1 / 120; continue; } swordFight(h, b, button); yield 1 / 120; }
    release();
    check(G.bossDefeated, `boss defeated (${res.fightT = +(st.t).toFixed(1)} s reel time)`);
    yield 0.1; check(!BR.sealed && BR.state === 'cleared', `gates open after the win (${BR.state})`);
    yield 1.4; check(BR.k === 0, `gates fully sunk (k ${BR.k})`);
    // 7) walk to the goal
    for (let k = 0; k < 120 * 60 && G.phase !== 'win' && G.phase !== 'card'; k++) {
      const prog = W.roadT(h.x, h.z), g = W.goal;
      if (dodgeStep(h, steer, tap)) { yield 1 / 120; continue; }
      if (prog > g.t - 0.01) steer(g.tx, g.tz); else { const p = W.roadAtT(Math.min(1, prog + 4 / W.road.length)); steer(p.x - h.x, p.z - h.z); }
      yield 1 / 120;
    }
    release();
    check(G.phase === 'win' || G.phase === 'card', `goal reached (${G.phase})`);
    const inv = res.invariants = invariants();
    check(inv.bossBeforeEntry === 0 && inv.bossOutsideRoom === 0 && inv.shotsThroughBarrier === 0 && inv.heroLeftRoomDuringFight === 0, `boss room checks: ${JSON.stringify({ bossBeforeEntry: inv.bossBeforeEntry, bossOutsideRoom: inv.bossOutsideRoom, shotsThroughBarrier: inv.shotsThroughBarrier, heroLeftRoomDuringFight: inv.heroLeftRoomDuringFight })}`);
    check(inv.statusStacked === 0 && inv.bossStatusApplied === 0 && inv.heroOutsideCorridor === 0 && inv.monstersInsideObstacles === 0 && inv.projectilesThroughObstacles === 0, `other invariants: ${JSON.stringify(inv)}`);
    res.room = { seals: BR.seals, opens: BR.opens, entries: BR.entries, barrierBlocks: S.barrierBlocks || 0, leashed: BR.leashed || 0 };
  })();
  let wait = 0, cond = null;
  st.update = (dt) => {
    st.t += dt;
    if (st.status !== 'running') return;
    if (wait > 0) { wait -= dt; if (wait > 0) return; }
    if (cond) { cond.t += dt; const ok = cond.until(); if (!ok && cond.t < cond.max) return; if (!ok) st.log.push(`timeout: ${cond.name || 'condition'}`); cond = null; }
    let r; try { r = gen.next(); } catch (e) { st.status = 'fail'; st.log.push('ERROR ' + (e && e.message || e)); G.errors.push(`reel bossroom: ${e && e.message}`); release(); return; }
    if (r.done) { release(); st.status = st.fails ? 'fail' : 'pass'; return; }
    const y = r.value; if (typeof y === 'number') wait = y; else if (y && y.until) cond = { until: y.until, max: y.max || 5, name: y.name, t: 0 };
  };
  return st;
}

export const MONSTER_REELS = { boss: bossReel, bossroom: bossRoomReel };
