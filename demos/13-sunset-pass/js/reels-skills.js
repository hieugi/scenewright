// Scripted runs for skills, cover and traps (?reel=<name>). They drive the REAL input path (inputKey, inputPointer at
// the projected screen position, inputButton); only the staging (where the hero stands, test dummies, a test turret)
// is set directly. Results in __check().gameplay.reel (status, log, result).
//   skills   — gains each skill, fires each with and without power; checks per-hit order sword > bow > staff, range
//              order staff > bow > wind slash > sword, casts 0.7 s (fire, ice) / 0.5 s (whirlwind) with a 60 % walk,
//              roll cancels a cast, arrows drop after ~11 u and do no damage once grounded, power counts (slashes =
//              stacks, three arrows / spells side by side; level 4 rings of 8 / 8 / 6 at ×0.8), staff effects (burn 2 ticks
//              of 3 restarted not stacked, slow 45 % refreshed not deepened, one push per whirlwind, none on a boss), weave
//              +30 %, key 1–3 casts toward the facing with the ±20° assist vs a click toward the cursor
//   balance  — one encounter (3 of a kind; the golem alone) per monster kind with each skill; logs time-to-kill and
//              damage taken per kind × skill (result.table), the balance evidence for the weakness table
//   cover    — hero behind each cover obstacle of a ranged encounter while a test turret (and the real archer, when
//              the monster builder has added it) shoots; then the hero shoots every skill into the cover
//   traps    — for each trap kind: standing in it hurts (control), rolling through it does not
//   skillshow (&sk=<id>&pw=<0..3>), trapshow (&trap=<kind>) and hurtshow — short deterministic stagings for frame strips
import { G, bus, dist2 } from './state.js';
import { inputKey, inputPointer, inputButton, gainSkill, updateCamera, SWORD, BOW, STAFF, SPELLS, SKILLS, WEAK, POWER, BURN, SLOW, PUSH } from './game.js';
import { spawnMonster, MONSTERS } from './monsters.js';
import { spawnProjectile, frostCount } from './projectiles.js';
import { spawnPickup } from './game.js';
import { alignTrap } from './traps.js';
import { dodgeStep } from './reels-monsters.js';
import { worldToScreen, CAM } from './render.js';

const SQ = Math.SQRT1_2;
const held = new Set();
function setKeys(want) {
  for (const k of [...held]) if (!want.has(k)) { inputKey(k, false); held.delete(k); }
  for (const k of want) if (!held.has(k)) { inputKey(k, true); held.add(k); }
}
/** WASD keys for a world direction and the (8-way) direction they actually produce. */
function dir8(dx, dz, thr = 0.38) {
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const up = -(dx + dz) * SQ, right = (dx - dz) * SQ, keys = new Set();
  if (up > thr) keys.add('KeyW'); if (up < -thr) keys.add('KeyS'); if (right > thr) keys.add('KeyD'); if (right < -thr) keys.add('KeyA');
  let mx = 0, mz = 0;
  if (keys.has('KeyW')) { mx -= SQ; mz -= SQ; } if (keys.has('KeyS')) { mx += SQ; mz += SQ; } if (keys.has('KeyD')) { mx += SQ; mz -= SQ; } if (keys.has('KeyA')) { mx -= SQ; mz += SQ; }
  const ml = Math.hypot(mx, mz) || 1; return { keys, x: mx / ml, z: mz / ml };
}
const _s = {};
function aimAt(x, y, z) { worldToScreen(x, y, z, _s); inputPointer(_s.x, _s.y); }
function tap(code) { inputKey(code, true); inputKey(code, false); }
let pressNext = false;
function click() { inputButton(true); pressNext = true; }          // released on the next step (a tap, not a hold)

// ------------------------------------------------------------------------------------------- staging
function stage({ power = 0, x, z, yaw } = {}) {
  const W = G.world, h = G.hero;
  for (const e of W.encounters) e.done = true;
  for (const m of G.monsters) m.dead = true;
  for (const p of G.projectiles) { p.life = -1; p.light = null; }
  G.pickups.length = 0;
  G.power = power; G.flags.god = false;
  if (x !== undefined) place(x, z, yaw);
  h.hp = h.maxHp; h.hurtT = 0; h.burnT = 0; h.state = 'idle'; h.stateT = 0; h.action = null; h.vx = h.vz = h.kx = h.kz = 0;
}
function place(x, z, yaw = 0) {
  const W = G.world, h = G.hero, r = W.resolveCircle(x, z, h.r);
  h.x = r.x; h.z = r.z; h.y = W.heightAt(h.x, h.z); h.vx = h.vz = h.kx = h.kz = 0; h.yaw = yaw;
  h.aimX = h.x + Math.sin(yaw) * 3; h.aimZ = h.z + Math.cos(yaw) * 3; CAM.lock = null;
  updateCamera(0, true);
}
function dummy(x, z, o = {}) {
  const m = spawnMonster('slime', x, z, { noAppear: true });
  m.invulnT = 0; m.yOff = 0; m.st = 'idle'; m.hp = m.maxHp = 1e5; m.noDrops = true; m.dummy = true; m.aware = false; m.home = { x: m.x, z: m.z }; m.maxK = 0;
  Object.assign(m, o); return m;
}
function pinDummies(dt = 0) {
  for (const m of G.monsters) if (m.dummy && !m.dead) { m.maxK = Math.max(m.maxK, Math.hypot(m.kx || 0, m.kz || 0)); m.pushDist = (m.pushDist || 0) + Math.hypot(m.pvx || 0, m.pvz || 0) * dt; m.x = m.home.x; m.z = m.home.z; m.kx = m.kz = 0; m.vx = m.vz = 0; }
}
function clearDummies() { for (const m of G.monsters) if (m.dummy) m.dead = true; }

// ------------------------------------------------------------------------------------------- runner
/** Generator script: yield a number (wait seconds, real step time) or { until: fn, max, name }. */
function scriptReel(name, gen, each) {
  const st = { name, status: 'running', log: [], t: 0, result: {}, fails: 0 };
  st.check = (cond, msg) => { if (cond) st.log.push('ok ' + msg); else { st.fails++; st.log.push('FAIL ' + msg); } return cond; };
  let it = null, wait = 0, cond = null;
  st.update = (dt) => {
    st.t += dt;
    if (pressNext) { inputButton(false); pressNext = false; }
    if (st.status !== 'running') return;
    if (each) each(st, dt);
    pinDummies(dt * (G.timeScale || 1));
    if (!it) it = gen(st);
    if (wait > 0) { wait -= dt; if (wait > 0) return; }
    if (cond) {
      cond.t += dt; const ok = cond.until();
      if (!ok && cond.t < cond.max) return;
      if (!ok) st.log.push(`timeout: ${cond.name || 'condition'}`);
      cond.ok = ok; cond = null;
    }
    let r;
    try { r = it.next(st.lastCond); } catch (e) { st.status = 'fail'; st.log.push('ERROR ' + (e && e.message || e)); G.errors.push(`reel ${name}: ${e && e.message}`); return; }
    if (r.done) { setKeys(new Set()); inputButton(false); st.status = st.fails ? 'fail' : 'pass'; return; }
    const y = r.value;
    if (typeof y === 'number') wait = y;
    else if (y && y.until) { cond = { until: y.until, max: y.max || 5, name: y.name, t: 0 }; st.lastCond = cond; }
  };
  return st;
}

// hit / shot / cast recorders shared by the reels
function recorder() {
  const R = { hits: [], shots: [], casts: [], hurts: [], dodges: 0, blocks: [] };
  // amount = as dealt; raw = without the weave bonus (dummies take no weakness multiplier)
  bus.on('hit', (e) => { if (e.m && e.m.dummy) R.hits.push({ amount: +e.amount.toFixed(2), raw: +(e.weave ? e.amount / 1.3 : e.amount).toFixed(2), base: e.base, mult: e.mult, weave: e.weave, skill: e.skill, kind: e.kind, element: e.element, id: e.m.id, t: G.time }); });
  bus.on('shot', (e) => { const h = G.hero; e.p._hx = h.x; e.p._hz = h.z; R.shots.push(e.p); });
  bus.on('cast', (e) => R.casts.push({ ...e, t: G.time }));
  bus.on('hurt', (e) => {
    const h = G.hero, tr = e.source === 'trap' ? G.traps.map((t) => ({ id: t.id, kind: t.kind, d: Math.hypot((t.slot.x || 0) - h.x, (t.slot.z || 0) - h.z), st: t.state })).sort((a, b) => a.d - b.d)[0] : null;
    R.hurts.push({ ...e, t: G.time, rolling: h.state === 'roll', last: R.lastRoll !== undefined ? +(G.time - R.lastRoll).toFixed(3) : null, trap: tr && { id: tr.id, kind: tr.kind, d: +tr.d.toFixed(2), st: tr.st } });
  });
  bus.on('roll', () => { R.lastRoll = G.time; });
  bus.on('block', (e) => R.blocks.push({ owner: e.p.owner, kind: e.p.kind, o: e.o.id }));
  bus.on('trapDodge', () => R.dodges++);
  return R;
}
const reach = (p) => Math.hypot(p.x - p._hx, p.z - p._hz);

// ------------------------------------------------------------------------------------------- skills
/** A straight lane on the meadow road clear of obstacles for 30 u at shot heights (for range tests). */
function findLane() {
  const W = G.world, a = W.at(3, 0), b = W.at(33, 0);
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, nx = -uz, nz = ux;
  for (const lat of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const x0 = a.x + nx * lat, z0 = a.z + nz * lat, y0 = W.heightAt(x0, z0);
    let ok = true;
    for (const yy of [0.9, 1.25, 1.5]) if (W.segmentBlocked(x0, z0, x0 + ux * 31, z0 + uz * 31, 0.7, y0 + yy)) ok = false;
    for (let s = 0; s <= 31 && ok; s += 1) { const x = x0 + ux * s, z = z0 + uz * s; if (W.heightAt(x, z) > y0 + 0.7 || W.excess(x, z) > 0.5) ok = false; }
    if (ok) return { x: x0, z: z0, ux, uz, nx, nz, yaw: Math.atan2(ux, uz), lat };
  }
  return { x: a.x, z: a.z, ux, uz, nx, nz, yaw: Math.atan2(ux, uz), lat: null };
}

function skillsReel() {
  const R = recorder();
  let lane = null, aimPt = null;
  const aimEach = () => { if (aimPt) aimAt(aimPt[0], G.hero.y + 0.6, aimPt[1]); };
  return scriptReel('skills', function* (st) {
    const h = G.hero; lane = findLane();
    st.check(lane.lat !== null, `clear 31 u lane found (lateral ${lane.lat})`);
    const at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat];
    const reset = (power = 0) => { stage({ power, x: lane.x, z: lane.z, yaw: lane.yaw }); aimPt = at(20); };
    const hitsSince = (n0, f = () => true) => R.hits.slice(n0).filter(f);
    const res = st.result; res.dmg = {}; res.range = {};
    const select = (id) => { for (let k = 0; k < 3 && G.slots.includes(id) && G.slots[G.activeSlot] !== id; k++) tap('KeyE'); return G.slots[G.activeSlot] === id; };

    // ---------------- sword: 30 at 1.4 u, nothing at 2.9 u (reach 1.9 + body)
    reset(0); yield 0.2;
    let m = dummy(...at(1.4)); let n0 = R.hits.length; click(); yield 0.5;
    let hs = hitsSince(n0, (e) => e.kind === 'sword'); res.dmg.sword = hs.length ? hs[0].raw : 0;
    st.check(res.dmg.sword === 30, `sword hit at 1.4 u deals ${res.dmg.sword} (30)`);
    clearDummies(); yield 0.35;
    m = dummy(...at(2.9)); n0 = R.hits.length; click(); yield 0.5;
    st.check(hitsSince(n0).length === 0, 'sword misses a dummy at 2.9 u'); res.range.sword = SWORD.reach;
    clearDummies(); yield 0.35;
    // combo: holding the button alternates swings A/B
    { const c0 = G.stats.swings; inputButton(true); yield 0.75; inputButton(false); yield 0.4; const n = G.stats.swings - c0; st.check(n >= 2, `holding the button chains ${n} alternating swings`); }
    // roll pressed during the strike is buffered and comes out in the recovery (cancel window)
    { reset(0); yield 0.3; click(); yield 0.03; const r0 = G.stats.rolls; tap('Space'); const rolledEarly = G.hero.state === 'roll'; yield 0.35;
      st.check(!rolledEarly && G.stats.rolls === r0 + 1, 'roll pressed in the strike is buffered and cuts the recovery'); yield 0.6; }

    // ---------------- wind slashes (power): reach ~5 u, N = stacks, pierce
    for (const pw of [1, 2, 3]) {
      reset(pw); yield 0.2; const s0 = R.shots.length; click(); yield 0.7;
      const sl = R.shots.slice(s0).filter((p) => p.kind === 'slash');
      st.check(sl.length === pw, `power ${pw}: one swing launches ${sl.length} wind slashes (${pw})`);
      if (pw === 1) res.range.slash = +Math.max(...sl.map(reach)).toFixed(2);
    }
    st.check(res.range.slash > 4.3 && res.range.slash < 6.2, `wind slash reach ${res.range.slash} u (~5)`);
    reset(1); yield 0.2; dummy(...at(3.6)); dummy(...at(4.8)); n0 = R.hits.length; click(); yield 0.7;
    hs = hitsSince(n0, (e) => e.kind === 'slash'); res.dmg.slash = hs.length ? hs[0].raw : 0;
    st.check(new Set(hs.map((e) => e.id)).size === 2, `a wind slash pierces: ${new Set(hs.map((e) => e.id)).size} dummies hit (2), ${res.dmg.slash} each`);
    clearDummies();

    // ---------------- bow: 14 at 8 u; arrow drops after ~11 u, lands, no damage once grounded, fades after 4 s
    gainSkill('bow'); reset(0); yield 0.1; st.check(select('bow'), 'E selects the bow'); yield 0.15;
    dummy(...at(8)); n0 = R.hits.length; click(); yield 0.8;
    hs = hitsSince(n0, (e) => e.kind === 'arrow'); res.dmg.bow = hs.length ? hs[0].raw : 0;
    st.check(res.dmg.bow === 14, `arrow at 8 u deals ${res.dmg.bow} (14)`); clearDummies(); yield 0.2;
    let s0 = R.shots.length; click(); yield 2.0;
    const ar = R.shots.slice(s0).find((p) => p.kind === 'arrow');
    res.arrow = ar ? { dropAt: +(ar.dropT || 0).toFixed(2), land: +(ar.landDist || 0).toFixed(2), grounded: ar.grounded, blocked: ar.blocked } : null;
    st.check(ar && ar.grounded && Math.abs(ar.dropT - 11) < 0.8, `arrow starts to drop at ${res.arrow && res.arrow.dropAt} u (~11)`);
    res.range.bow = ar ? +reach(ar).toFixed(2) : 0;
    st.check(res.range.bow > 12 && res.range.bow < 20, `arrow lands at ${res.range.bow} u`);
    if (ar) { n0 = R.hits.length; dummy(ar.x, ar.z); yield 0.6; st.check(hitsSince(n0).length === 0, 'a grounded arrow does no damage (dummy placed on it)'); clearDummies(); yield 1.6;
      st.check(G.projectiles.includes(ar), 'stuck arrow still there ~4 s after landing'); yield 1.4; st.check(!G.projectiles.includes(ar), 'stuck arrow faded and removed after 4 s'); }
    for (const pw of [1, 2, 3]) {
      reset(pw); yield 0.1; dummy(...at(7)); s0 = R.shots.length; n0 = R.hits.length; click(); yield 0.7;
      const n = R.shots.slice(s0).filter((p) => p.kind === 'arrow').length, d = hitsSince(n0, (e) => e.kind === 'arrow');
      const want = +(14 * (pw <= 1 ? 1 : 1 + 0.25 * (pw - 1))).toFixed(2);
      st.check(n === 3 && d.length && d[0].raw === want, `power ${pw}: ${n} arrows side by side (3), ${d.length ? d[0].raw : 0} each (${want})`);
      clearDummies();
    }

    // ---------------- staff: fire, cast 0.7 s (press-and-release: releasing early does nothing), 60 % walk, splash, burn
    gainSkill('fire'); reset(0); yield 0.1; st.check(select('fire'), 'E selects the fire ball'); yield 0.1;
    const fx = dummy(...at(12)), fx2 = dummy(...at(12.4, 1.0)); n0 = R.hits.length; let c0 = R.casts.length; click();
    yield { until: () => R.casts.slice(c0).some((c) => c.phase === 'start'), max: 1, name: 'cast start' };
    setKeys(dir8(-lane.nx, -lane.nz).keys); yield 0.3; const castBar = G.hero.cast ? { ...G.hero.cast } : null;
    const castV = Math.hypot(G.hero.vx, G.hero.vz); setKeys(new Set());
    st.check(castBar && Math.abs(castBar.total - SPELLS.fire.cast) < 1e-6 && castBar.t > 0.2 && castBar.t < 0.4, `HUD cast bar G.hero.cast = ${castBar && JSON.stringify({ t: +castBar.t.toFixed(2), total: castBar.total, k: +castBar.k.toFixed(2) })}`);
    st.check(Math.abs(castV - 5.2 * STAFF.walk) < 0.35, `walks at ${castV.toFixed(2)} u/s while casting (60 % = ${(5.2 * STAFF.walk).toFixed(2)})`);
    yield { until: () => R.casts.slice(c0).some((c) => c.phase === 'release'), max: 2, name: 'cast release' };
    const cs = R.casts.slice(c0), castTime = cs.find((c) => c.phase === 'release').t - cs.find((c) => c.phase === 'start').t;
    res.castTime = { fire: +castTime.toFixed(3) }; st.check(Math.abs(castTime - SPELLS.fire.cast) < 0.03, `fire cast takes ${res.castTime.fire} s (${SPELLS.fire.cast}), button released at once`);
    const hp0 = fx.hp; yield 1.0;
    hs = hitsSince(n0, (e) => e.kind === 'fire'); res.dmg.fire = hs.length ? hs[0].raw : 0;
    const spl = hitsSince(n0, (e) => e.kind === 'splash' && e.id === fx2.id);
    st.check(res.dmg.fire === 10, `fire ball deals ${res.dmg.fire} (10)`);
    st.check(spl.length === 1 && spl[0].raw === SPELLS.fire.splash.dmg, `fire splash reaches the dummy beside it (${spl.length ? spl[0].raw : 0}, want ${SPELLS.fire.splash.dmg})`);
    yield 2.4; const burn = +(hp0 - (hs.length ? hs[0].amount : 10) - fx.hp).toFixed(1); res.burn = burn;
    st.check(Math.abs(burn - 2 * BURN.dmg) < 0.01, `burn deals ${burn} in 2 ticks over 2 s (${2 * BURN.dmg})`); clearDummies();
    // burn never stacks: a power-1 volley (three balls on one target) and a second cast while it burns only restart it
    { const bt = []; const off = bus.on('burnTick', (e) => bt.push({ id: e.m.id, t: G.time, a: e.amount }));
      reset(1); yield 0.1; const fb = dummy(...at(9)), s00 = G.stats.statusStacked; n0 = R.hits.length; click();
      yield { until: () => hitsSince(n0, (e) => e.id === fb.id && e.kind === 'fire').length > 0, max: 2.5, name: 'burn hit 1' };
      const t1 = G.time; yield 0.25; const h1 = hitsSince(n0, (e) => e.id === fb.id && e.kind === 'fire').length;
      G.power = 0; click();
      yield { until: () => hitsSince(n0, (e) => e.id === fb.id && e.kind === 'fire').length > h1, max: 2.5, name: 'burn hit 2' };
      const t2 = G.time, end2 = fb.burn ? +(fb.burn.end - t2).toFixed(2) : null; yield 3.2;
      const ticks = bt.filter((e) => e.id === fb.id), gaps = ticks.slice(1).map((e, i) => +(e.t - ticks[i].t).toFixed(2));
      res.burnStack = { volleyHits: h1, secondHitAfter: +(t2 - t1).toFixed(2), endAfterSecond: end2, ticks: ticks.map((e) => +(e.t - t1).toFixed(2)), gaps };
      st.check(h1 >= 1 && end2 !== null && Math.abs(end2 - BURN.t) < 0.02 && ticks.length >= 2 && ticks.length <= 3 && gaps.every((g) => g >= 0.95) && ticks.every((e) => Math.abs(e.a - BURN.dmg) < 1e-6) && !fb.burn && G.stats.statusStacked === s00,
        `burn does not stack: ${h1} volley hit(s), re-hit after ${res.burnStack.secondHitAfter} s restarts 2 s (${end2} s left), ticks at ${res.burnStack.ticks.join(', ')} s, gaps ${gaps.join(', ')}`);
      if (typeof off === 'function') off(); clearDummies(); }
    // range: no target
    reset(0); yield 0.2; s0 = R.shots.length; click(); yield 0.9 + 26 / SPELLS.fire.speed + 0.5;
    const fb = R.shots.slice(s0).find((p) => p.kind === 'fire'); res.range.staff = fb ? +reach(fb).toFixed(2) : 0;
    st.check(res.range.staff > 24 && res.range.staff < 28, `fire ball flies ${res.range.staff} u (~26)`);
    // roll cancels a cast: no spell comes out
    reset(0); yield 0.2; s0 = R.shots.length; c0 = R.casts.length; click(); yield 0.35; tap('Space'); yield 1.2;
    st.check(R.casts.slice(c0).some((c) => c.phase === 'cancel') && !R.shots.slice(s0).some((p) => p.kind === 'fire') && !G.hero.cast, 'a roll cancels the cast (no spell, cast bar cleared)');
    // power: three side by side
    reset(1); yield 0.2; s0 = R.shots.length; click(); yield 1.0;
    st.check(R.shots.slice(s0).filter((p) => p.kind === 'fire').length === 3, 'power 1: three fire balls side by side'); yield 0.5;

    // ---------------- ice (sword leaves: FIFO), slow + frost decal
    gainSkill('ice'); st.check(G.slots.join() === 'bow,fire,ice', `FIFO after ice: ${G.slots.join()}`);
    reset(0); yield 0.1; select('ice'); yield 0.1; const ix = dummy(...at(12)); n0 = R.hits.length; c0 = R.casts.length; click(); yield 1.6;
    hs = hitsSince(n0, (e) => e.kind === 'ice'); res.dmg.ice = hs.length ? hs[0].raw : 0;
    { const cs2 = R.casts.slice(c0), a = cs2.find((c) => c.phase === 'start'), b = cs2.find((c) => c.phase === 'release'); res.castTime.ice = a && b ? +(b.t - a.t).toFixed(3) : null; }
    st.check(Math.abs(res.castTime.ice - SPELLS.ice.cast) < 0.03, `ice cast takes ${res.castTime.ice} s (${SPELLS.ice.cast})`);
    st.check(res.dmg.ice === 10 && ix.slowT > 0 && Math.abs(ix.slowK - 0.45) < 1e-6, `ice ball deals ${res.dmg.ice} (10) and slows 45 % (slowT ${ix.slowT.toFixed(2)})`);
    st.check(frostCount() > 0, `frost decal left (${frostCount()})`);
    // slow never deepens: two more ice hits only refresh the 2.5 s; no freeze any more
    { const s00 = G.stats.statusStacked, ks = [], ts = [];
      for (let k = 0; k < 2; k++) { const n1 = R.hits.length; click(); yield { until: () => hitsSince(n1, (e) => e.id === ix.id && e.kind === 'ice').length > 0, max: 2.5, name: 'ice re-hit' }; ks.push(ix.slowK); ts.push(+ix.slowT.toFixed(2)); }
      res.slowRefresh = { k: ks, t: ts };
      st.check(ks.every((k) => Math.abs(k - SLOW.k) < 1e-6) && ts.every((t) => t > SLOW.t - 0.05) && !(ix.frozenT > 0) && G.stats.statusStacked === s00, `ice re-hits refresh the slow (time ${ts.join(', ')} s), never deeper (${ks.join(', ')}), no freeze`); }
    clearDummies();

    // ---------------- whirlwind (bow leaves), pierces, pushes back once (w1 is wide: the whirlwind stays on it 2 ticks), slow travel
    gainSkill('wind'); st.check(G.slots.join() === 'fire,ice,wind', `FIFO after wind: ${G.slots.join()}`);
    reset(0); yield 0.1; select('wind'); yield 0.1; const w1 = dummy(...at(6), { r: 1.4 }), w2 = dummy(...at(9)); n0 = R.hits.length; s0 = R.shots.length; c0 = R.casts.length; click(); yield 0.6 + 9 / SPELLS.wind.speed + 0.5;
    { const cs2 = R.casts.slice(c0), a = cs2.find((c) => c.phase === 'start'), b = cs2.find((c) => c.phase === 'release'); res.castTime.wind = a && b ? +(b.t - a.t).toFixed(3) : null; }
    st.check(Math.abs(res.castTime.wind - SPELLS.wind.cast) < 0.03, `whirlwind cast takes ${res.castTime.wind} s (${SPELLS.wind.cast})`);
    hs = hitsSince(n0, (e) => e.kind === 'wind'); res.dmg.wind = hs.length ? hs[0].raw : 0;
    st.check(new Set(hs.map((e) => e.id)).size === 2 && res.dmg.wind === 8, `whirlwind pierces (${new Set(hs.map((e) => e.id)).size} hit, 8 per tick: ${res.dmg.wind}; ${hs.length} ticks)`);
    res.push = { d1: +(w1.pushDist || 0).toFixed(2), d2: +(w2.pushDist || 0).toFixed(2), n1: w1.pushN || 0, n2: w2.pushN || 0, ticks: hs.length };
    const t1n = hs.filter((e) => e.id === w1.id).length; res.push.ticksW1 = t1n;
    st.check(w1.pushN === 1 && w2.pushN === 1 && Math.abs(w1.pushDist - PUSH.dist) < 0.15 && Math.abs(w2.pushDist - PUSH.dist) < 0.15 && t1n >= 2, `whirlwind pushes each monster once, ${res.push.d1} / ${res.push.d2} u (${PUSH.dist}), not again on its later ticks (${t1n} ticks on the first)`);
    // a power-4 ring of whirlwinds on one target: still one push at a time
    { reset(4); yield 0.1; const w3 = dummy(...at(4)), s00 = G.stats.statusStacked; click(); yield 0.45 + 4 / SPELLS.wind.speed + 1.0;
      st.check(w3.pushN === 1 && G.stats.statusStacked === s00, `power-4 whirlwinds on one monster: ${w3.pushN} push, statusStacked +${G.stats.statusStacked - s00}`); }
    const ww = R.shots.slice(s0).find((p) => p.kind === 'wind'); st.check(ww && Math.hypot(ww.vx, ww.vz) < 9 && Math.hypot(ww.vx, ww.vz) < SPELLS.fire.speed * 0.6, `whirlwind travels slowly (${ww ? Math.hypot(ww.vx, ww.vz).toFixed(1) : '?'} u/s)`);
    clearDummies();

    // ---------------- bosses take a spell's direct damage only (stone-skin row), no burn, slow or push
    { reset(0); yield 0.1; const [gx, gz] = at(13); const g = spawnMonster('golem', gx, gz, {}); g.dummy = true; g.weakAs = 'golem'; g.noDrops = true; g.invulnT = 0; g.home = { x: g.x, z: g.z }; g.maxK = 0;
      const b00 = G.stats.bossStatusApplied, got = {};
      const hitOn = (e) => e.m === g; const offH = bus.on('hit', (e) => { if (hitOn(e)) got[e.element] = +(e.amount / (e.weave ? 1.3 : 1)).toFixed(2); });   // without the weave bonus
      for (const id of ['fire', 'ice', 'wind']) {
        if (!G.slots.includes(id)) gainSkill(id); select(id); yield 0.1; click();
        yield { until: () => got[id] !== undefined, max: 3.5, name: 'boss ' + id };
        yield 0.3; st.check(!g.burn && !(g.slowT > 0) && !(g.pushT > 0) && !g.pushN && (g.pushDist || 0) === 0 && g.maxK < 0.05, `boss hit by ${id}: ${got[id]} damage (stone skin ×${WEAK.golem[id]}), no burn / slow / push`);
      }
      yield 2.2; res.bossSpells = got;
      st.check(G.stats.bossStatusApplied === b00 && Math.abs(got.fire - SPELLS.fire.dmg * WEAK.golem.fire) < 0.01 && Math.abs(got.ice - SPELLS.ice.dmg * WEAK.golem.ice) < 0.01, `boss: direct damage only (fire ${got.fire}, ice ${got.ice}, wind ${got.wind}), bossStatusApplied ${G.stats.bossStatusApplied}`);
      if (typeof offH === 'function') offH(); g.dead = true; g.noDrops = true; G.boss = null; yield 0.2; G.bossDefeated = false; }

    // ---------------- power level 4: rings round the hero (8 slashes, 8 arrows, 6 spells), ×0.8 damage
    res.ring = {};
    // level 4 = the level-3 forward attack (3) plus a ring of 5 more at ×0.8, so a single target in front takes ≥ level 3
    for (const [id, kind, fwd] of [['sword', 'slash', SWORD.slash.dmg], ['bow', 'arrow', BOW.dmg * 1.5], ['wind', 'wind', SPELLS.wind.dmg * 1.5]]) {
      if (!G.slots.includes(id)) gainSkill(id);
      reset(4); yield 0.1; select(id); yield 0.1; const s1 = R.shots.length; click(); yield id === 'sword' ? 0.6 : id === 'bow' ? 0.5 : 0.8;
      const sh = R.shots.slice(s1).filter((p) => p.kind === kind && p.owner === 'hero'), front = sh.filter((p) => !p.ring), ring = sh.filter((p) => p.ring);
      res.ring[id] = { n: sh.length, front: front.length, ring: ring.length, frontDmg: front.length ? +front[0].dmg.toFixed(2) : 0, ringDmg: ring.length ? +ring[0].dmg.toFixed(2) : 0 };
      st.check(front.length === 3 && ring.length === POWER.ringN && Math.abs(front[0].dmg - fwd) < 1e-6 && Math.abs(ring[0].dmg - fwd * POWER.ringK) < 1e-6,
        `power 4 ${id}: ${front.length} forward at ${res.ring[id].frontDmg} (level 3: ${+fwd.toFixed(2)}) + ring of ${ring.length} at ${res.ring[id].ringDmg} (×0.8)`);
      yield 0.6;
    }
    // ---------------- weave: the first hit of a different skill within 2 s of another skill's hit deals +30 %
    {
      if (!G.slots.includes('bow')) gainSkill('bow'); if (!G.slots.includes('sword')) gainSkill('sword');
      reset(0); yield 2.2; const wd = dummy(...at(1.4)); select('sword'); yield 0.1; n0 = R.hits.length; click(); yield 0.5;
      select('bow'); yield 0.05; click(); yield 0.5; click(); yield 0.5;
      const hw = hitsSince(n0, (e) => e.id === wd.id), sw = hw.find((e) => e.kind === 'sword'), ar = hw.filter((e) => e.kind === 'arrow');
      res.weave = { sword: sw && sw.amount, arrows: ar.map((e) => `${e.amount}${e.weave ? 'w' : ''}`).join(' ') };
      st.check(sw && !sw.weave && ar.length >= 2 && ar[0].weave && Math.abs(ar[0].amount - BOW.dmg * 1.3) < 0.01 && !ar[1].weave, `weave: sword ${sw && sw.amount}, then arrows ${res.weave.arrows} (first +30 %, second plain)`);
      clearDummies();
    }
    // ---------------- two ways to fire: key 1–3 toward the facing (±20° assist), the mouse toward the cursor
    {
      reset(0); yield 0.1; const iS = G.slots.indexOf('sword');
      // facing set by walking along the lane; a dummy 15° off the facing gets the swing (assist); one 40° off does not
      setKeys(dir8(lane.ux, lane.uz).keys); yield 0.25; setKeys(new Set()); yield 0.4;
      const f = { ...G.hero.facing }, fy = Math.atan2(f.x, f.z), hx = G.hero.x, hz = G.hero.z;
      const d15 = dummy(hx + Math.sin(fy + 0.26) * 2.2, hz + Math.cos(fy + 0.26) * 2.2, { assist: true });
      n0 = R.hits.length; tap('Digit' + (iS + 1)); yield 0.12; const yawK = G.hero.yaw; yield 0.4;
      st.check(Math.abs(((yawK - (fy + 0.26)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.08 && hitsSince(n0, (e) => e.id === d15.id).length === 1, `key ${iS + 1}: swing turns ${((yawK - fy) * 180 / Math.PI).toFixed(0)}° off the facing onto the dummy 15° off (assist), hit`);
      clearDummies(); yield 0.3;
      const d40 = dummy(hx + Math.sin(fy + 0.7) * 5, hz + Math.cos(fy + 0.7) * 5, { assist: true });
      tap('Digit' + (iS + 1)); yield 0.12; const yaw40 = G.hero.yaw; yield 0.4;
      st.check(Math.abs(((yaw40 - fy) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.08, `key ${iS + 1}: a dummy 40° off is outside the assist, the swing goes along the facing (${((yaw40 - fy) * 180 / Math.PI).toFixed(0)}°)`);
      clearDummies(); yield 0.3;
      // mouse: the cursor 90° to the side; the hero turns there for the swing, the facing stays, then turns back
      select('sword'); aimPt = [hx + Math.sin(fy + Math.PI / 2) * 4, hz + Math.cos(fy + Math.PI / 2) * 4]; yield 0.05;
      click(); yield 0.12; const yawM = G.hero.yaw; yield 0.9;
      const back = G.hero.yaw;
      res.fire2 = { keyAssistDeg: +((yawK - fy) * 180 / Math.PI).toFixed(1), mouseDeg: +((yawM - fy) * 180 / Math.PI).toFixed(1), backDeg: +((back - fy) * 180 / Math.PI).toFixed(1) };
      st.check(Math.abs(((yawM - fy - Math.PI / 2) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.2 && Math.abs(Math.atan2(G.hero.facing.x, G.hero.facing.z) - fy) < 1e-6 && Math.abs(((back - fy) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.15,
        `mouse: swing toward the cursor (${res.fire2.mouseDeg}° off the facing), facing unchanged, hero turns back (${res.fire2.backDeg}°)`);
      aimPt = at(20);
      // hold a key: repeats (bow)
      const iB = G.slots.indexOf('bow'), b0 = R.shots.length; inputKey('Digit' + (iB + 1), true); yield 1.2; inputKey('Digit' + (iB + 1), false); yield 0.2;
      const nb = R.shots.slice(b0).filter((p) => p.kind === 'arrow').length; res.fire2.holdArrows = nb;
      st.check(nb >= 3, `holding key ${iB + 1} repeats the bow (${nb} arrows in 1.2 s)`);
    }

    // ---------------- orders
    const D = res.dmg, Rg = res.range, staffMax = Math.max(D.fire, D.ice, D.wind);
    st.check(D.sword > D.bow && D.bow > staffMax, `damage order sword ${D.sword} > bow ${D.bow} > staff ${staffMax}`);
    st.check(Rg.staff > Rg.bow && Rg.bow > Rg.slash && Rg.slash > Rg.sword, `range order staff ${Rg.staff} > bow ${Rg.bow} > wind slash ${Rg.slash} > sword ${Rg.sword}`);
    st.check(G.stats.projectilesThroughObstacles === 0, `projectilesThroughObstacles ${G.stats.projectilesThroughObstacles}`);
    st.check(G.stats.statusStacked === 0 && G.stats.bossStatusApplied === 0, `statusStacked ${G.stats.statusStacked}, bossStatusApplied ${G.stats.bossStatusApplied}`);
    res.slots = G.slots.slice();
  }, aimEach);
}

// ------------------------------------------------------------------------------------------- cover
function coverReel() {
  const R = recorder();
  let aimPt = null, turret = null;
  return scriptReel('cover', function* (st) {
    const W = G.world, h = G.hero, res = st.result; res.cases = [];
    const encs = W.encounters.filter((e) => e.ranged && !e.boss && e.cover.length);
    st.check(encs.length > 0, `${encs.length} ranged encounters with cover`);
    for (const e of encs.slice(0, 3)) {
      for (const oid of e.cover) {
        const o = W.obstacles[oid], ux = (o.x - e.x) / Math.hypot(o.x - e.x, o.z - e.z), uz = (o.z - e.z) / Math.hypot(o.x - e.x, o.z - e.z);
        const back = (o.R || 1) + 0.9, hx = o.x + ux * back, hz = o.z + uz * back;
        stage({ x: hx, z: hz, yaw: Math.atan2(-ux, -uz) }); turret = { x: e.x, z: e.z, y: W.heightAt(e.x, e.z) };
        yield 0.15;
        // enemy side: arrows at two heights and slow orbs, aimed at the hero
        const hurt0 = R.hurts.length, b0 = R.blocks.length, th0 = G.stats.projectilesThroughObstacles; let shots = 0;
        for (let k = 0; k < 8; k++) {
          const dx = G.hero.x - turret.x, dz = G.hero.z - turret.z, l = Math.hypot(dx, dz), sp = (k - 3.5) * 0.02;
          const ca = Math.cos(sp), sa = Math.sin(sp), ddx = (dx * ca - dz * sa) / l, ddz = (dx * sa + dz * ca) / l, orb = k % 4 === 3;
          spawnProjectile({ kind: orb ? 'orb' : 'arrow', owner: 'enemy', x: turret.x + ddx * 0.6, y: turret.y + (k % 2 ? 1.0 : 1.3), z: turret.z + ddz * 0.6, dirX: ddx, dirZ: ddz, speed: orb ? 8 : 18, dmg: 6, r: orb ? 0.3 : 0.12, range: 30, life: 5, color: [1.6, 0.6, 0.3] });
          shots++; yield 0.12;
        }
        yield { until: () => !G.projectiles.some((p) => p.owner === 'enemy' && !p.blocked && !p.grounded), max: 4, name: 'enemy shots resolved' };
        const eb = R.blocks.slice(b0).filter((b) => b.owner === 'enemy' && b.o === oid).length, hurts = R.hurts.length - hurt0;
        // hero side: every skill fired into the cover from behind it (real input: aim at the turret, click)
        const hb0 = R.blocks.length, hs0 = R.shots.length, hh1 = R.hurts.length;
        const target = dummy(turret.x, turret.z), hh0 = R.hits.length; aimPt = [turret.x, turret.z];
        for (const [id, pw] of [['sword', 1], ['bow', 1], ['fire', 0], ['ice', 0], ['wind', 0]]) {
          if (!G.slots.includes(id)) gainSkill(id);
          for (let k = 0; k < 3 && G.slots[G.activeSlot] !== id; k++) tap('KeyE');
          G.power = pw; G.hero.x = hx; G.hero.z = hz; G.hero.vx = G.hero.vz = 0; yield 0.1;
          click(); yield id === 'sword' || id === 'bow' ? 0.6 : 1.4;
        }
        yield { until: () => !G.projectiles.some((p) => p.owner === 'hero' && !p.blocked && !p.grounded), max: 6, name: 'hero shots resolved' };
        const heroShots = R.shots.slice(hs0).filter((p) => p.owner === 'hero'), heroBlocked = heroShots.filter((p) => p.blocked).length;
        const dummyHits = R.hits.slice(hh0).filter((x) => x.id === target.id && x.kind !== 'sword').length;
        clearDummies(); aimPt = null;
        const c = { enc: e.id, cover: oid, kind: o.kind, y1: +(o.y1 - W.heightAt(o.x, o.z)).toFixed(2), enemyShots: shots, enemyBlocked: eb, heroHurt: hurts, heroShots: heroShots.length, heroBlocked, targetHit: dummyHits, hurtWhileShooting: R.hurts.slice(hh1).map((x) => x.source + (x.trap ? ':' + x.trap.kind : '')), through: G.stats.projectilesThroughObstacles - th0 };
        res.cases.push(c);
        st.check(hurts === 0 && eb === shots, `enc ${e.id} cover ${o.kind}#${oid} (top ${c.y1} u): ${eb}/${shots} enemy shots blocked, hero hurt ${hurts}`);
        st.check(heroBlocked === heroShots.length && dummyHits === 0, `enc ${e.id} cover ${o.kind}#${oid}: ${heroBlocked}/${heroShots.length} hero shots blocked, target hit ${dummyHits}`);
      }
    }
    // the real archer (monster builder), if present: the hero stays in cover for 6 s
    if (MONSTERS.archer) {
      const e = encs[0], o = W.obstacles[e.cover[0]], ux = (o.x - e.x) / Math.hypot(o.x - e.x, o.z - e.z), uz = (o.z - e.z) / Math.hypot(o.x - e.x, o.z - e.z);
      stage({ x: o.x + ux * ((o.R || 1) + 0.9), z: o.z + uz * ((o.R || 1) + 0.9), yaw: Math.atan2(-ux, -uz) });
      const a = spawnMonster('archer', e.x, e.z, {}); a.aware = true; a.noDrops = true; const hurt0 = R.hurts.length, b0 = R.blocks.length;
      yield 6; res.archer = { blocked: R.blocks.slice(b0).filter((b) => b.owner === 'enemy').length, hurts: R.hurts.slice(hurt0).filter((x) => x.source !== 'trap').length };
      st.log.push(`real archer for 6 s: ${res.archer.blocked} arrows blocked, hero hurt ${res.archer.hurts} (it may walk round the cover)`);
      a.dead = true;
    } else st.log.push('no archer def yet: test turret only');
    res.projectilesThroughObstacles = G.stats.projectilesThroughObstacles;
    st.check(G.stats.projectilesThroughObstacles === 0, `projectilesThroughObstacles ${G.stats.projectilesThroughObstacles}`);
  }, () => { if (aimPt) aimAt(aimPt[0], G.hero.y + 0.6, aimPt[1]); });
}

// ------------------------------------------------------------------------------------------- traps
/** Where to stand and how to cross each trap kind: centre of the hazard, crossing direction, start distance. */
function trapPlan(t) {
  const W = G.world, s = t.slot;
  if (t.kind === 'spikes') { const d = dir8(Math.sin(s.rot), Math.cos(s.rot)); return { cx: s.x, cz: s.z, d, start: 1.75, ready: () => t.state === 'active' && t.k >= 0.35 && t.u - s.rattle < 0.12 }; }
  if (t.kind === 'fire') {
    const cx = s.x + s.dirX * 5.2, cz = s.z + s.dirZ * 5.2, p = W.roadAt(W.sAt(cx, cz));
    const d = dir8(p.tx, p.tz), sin = Math.abs(d.x * s.dirZ - d.z * s.dirX) || 1;
    return { cx, cz, d, start: 1.45 / sin, ready: () => t.state === 'active' && t.len >= s.length * 0.95 && t.u < 0.4 };
  }
  if (t.kind === 'log') {
    const d = dir8(s.axisX, s.axisZ), along = d.x * s.axisX + d.z * s.axisZ;
    // wait outside the swing zone (±2.7 u); go when the log has just passed the bottom coming toward the hero: they meet mid-roll
    return { cx: s.x, cz: s.z, d, start: 2.85, ready: () => { const ax = t.Lr * Math.sin(t.theta) * Math.sign(along); return ax > -0.8 && ax < -0.1 && t.omega * Math.sign(along) < 0; } };
  }
  // boulders: stand on a leg of the path, face uphill, roll into the boulder as it arrives
  const P = s.path, k = Math.floor(P.length * 0.45), up = [P[k - 1][0] - P[k][0], P[k - 1][2] - P[k][2]];
  const d = dir8(up[0], up[1]);
  return { cx: P[k][0], cz: P[k][2], d, start: 0, ready: () => t.list.some((b) => { if (b.drop > 0) return false; const h = G.hero, gap = Math.hypot(b.x - h.x, b.z - h.z) - (s.radius + h.r); return gap > 0 && gap < (b.v + 6.5) * 0.075; }) };
}
function trapsReel() {
  const R = recorder();
  return scriptReel('traps', function* (st) {
    const res = st.result; res.cases = [];
    const pick = ['spikes', 'fire', 'log', 'boulders'].map((k) => G.traps.find((t) => t.kind === k)).filter(Boolean);
    st.check(pick.length === 4, `trap kinds present: ${pick.map((t) => t.kind).join(', ')}`);
    for (const t of pick) {
      const P = trapPlan(t), c = { kind: t.kind };
      // control: standing in it hurts
      stage({ x: P.cx, z: P.cz, yaw: Math.atan2(P.d.x, P.d.z) }); const h0 = R.hurts.length;
      yield { until: () => R.hurts.slice(h0).some((x) => x.source === 'trap'), max: t.kind === 'boulders' ? 9 : 4, name: `${t.kind} control hit` };
      c.standingHurt = R.hurts.slice(h0).filter((x) => x.source === 'trap').length;
      st.check(c.standingHurt > 0, `${t.kind}: standing in it hurts (${R.hurts.slice(h0).filter((x) => x.source === 'trap').map((x) => x.amount).join(',')})`);
      yield 1.2;
      // roll through, three times
      c.rolls = [];
      for (let n = 0; n < 3; n++) {
        stage({ x: P.cx - P.d.x * P.start, z: P.cz - P.d.z * P.start, yaw: Math.atan2(P.d.x, P.d.z) }); yield 0.05;
        yield { until: P.ready, max: t.kind === 'boulders' ? 10 : 5, name: `${t.kind} ready` };
        const hu0 = R.hurts.length, d0 = R.dodges, rw0 = G.stats.trapHitsWhileRolling; let under = false;
        setKeys(P.d.keys); tap('Space');
        for (let k = 0; k < 150; k++) {                    // the roll, then walk on until clear of the hazard
          if (t.kind === 'log' && G.hero.state === 'roll') { const s = t.slot, h = G.hero, along = (h.x - s.x) * s.axisX + (h.z - s.z) * s.axisZ; if (Math.abs(along - t.Lr * Math.sin(t.theta)) < 0.32 + h.r) under = true; }
          yield 1 / 120;
          if (k > 16 && G.hero.state !== 'roll' && t.kind === 'boulders') break;
          if (k > 16 && t.kind !== 'boulders' && (G.hero.x - P.cx) * P.d.x + (G.hero.z - P.cz) * P.d.z > Math.max(P.start, 1.5)) break;
        }
        setKeys(new Set()); yield 0.5;
        const hurtT = R.hurts.slice(hu0).filter((x) => x.source === 'trap');
        const r = { hurt: hurtT.length, dodged: R.dodges - d0, under, hitsWhileRolling: G.stats.trapHitsWhileRolling - rw0, detail: hurtT };
        c.rolls.push(r);
        st.check(r.hurt === 0 && r.hitsWhileRolling === 0 && (t.kind === 'log' ? r.under : r.dodged > 0), `${t.kind} roll ${n + 1}: hurt ${r.hurt}, ${t.kind === 'log' ? `passed under the log ${r.under}` : `dodged by i-frames ${r.dodged}`}`);
      }
      res.cases.push(c);
    }
    res.trapHitsWhileRolling = G.stats.trapHitsWhileRolling; res.trapBlockedByRoll = G.stats.trapBlockedByRoll;
    st.check(G.stats.trapHitsWhileRolling === 0, `trapHitsWhileRolling ${G.stats.trapHitsWhileRolling}`);
  });
}

// ------------------------------------------------------------------------------------------- showcases (frame strips)
function skillShowReel() {
  const P = G.params, id = P.sk || 'sword', pw = Math.max(0, Math.min(4, +(P.pw || 0)));
  let aimPt = null;
  return scriptReel('skillshow', function* (st) {
    const lane = findLane(), at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat];
    if (id !== 'sword' && !G.slots.includes(id)) gainSkill(id);
    stage({ power: pw, x: lane.x, z: lane.z, yaw: lane.yaw }); aimPt = at(20);
    for (let k = 0; k < 3 && G.slots[G.activeSlot] !== id; k++) tap('KeyE');
    const far = id === 'sword' ? (pw ? 4 : 1.5) : id === 'bow' ? 9 : 12;
    dummy(...at(far, 0.3)); if (id !== 'sword') dummy(...at(far + 2.5, -1.2));
    if (P.lock !== '0') { const c = at(id === 'sword' ? (pw ? 2.5 : 1.0) : id === 'bow' ? (P.drop ? 13 : 5) : 7); CAM.lock = [c[0], G.hero.y + 0.8, c[1]]; }
    CAM.zoom = CAM.zoomT = +(P.zoom || (id === 'sword' ? 1.4 : 1.15));
    yield 0.5; click();
    yield 4;
  }, () => { if (aimPt) aimAt(aimPt[0], G.hero.y + 0.6, aimPt[1]); });
}
/** effectshow (&fx=burn|slow|push|boss): one staff effect on a live monster for frame strips (user notes 2026-11-27):
 * burn on a slime, slow on a goblin, push on a goblin, and fire / ice / whirlwind on a dormant golem (no effect). */
function effectShowReel() {
  const P = G.params, fx = P.fx || 'burn', id = { burn: 'fire', slow: 'ice', push: 'wind', boss: 'fire' }[fx] || 'fire';
  let aimPt = null, tgt = null;
  return scriptReel('effectshow', function* (st) {
    const lane = findLane(), at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat];
    for (const k of ['fire', 'ice', 'wind']) if (!G.slots.includes(k)) gainSkill(k);
    stage({ power: 0, x: lane.x, z: lane.z, yaw: lane.yaw }); G.flags.god = true;
    const far = fx === 'boss' ? 13 : fx === 'push' ? 6 : 9, [x, z] = at(far, 0.2);
    tgt = spawnMonster(fx === 'boss' ? 'golem' : fx === 'burn' ? 'slime' : 'goblin', x, z, { noAppear: true });
    tgt.invulnT = 0; tgt.noDrops = true; tgt.yOff = 0; tgt.home = { x: tgt.x, z: tgt.z }; if (!tgt.boss) { tgt.hp = tgt.maxHp = 1e5; tgt.st = 'idle'; tgt.senseT = 1e9; }
    const c = at(fx === 'boss' ? 9 : far * 0.62); CAM.lock = [c[0], G.hero.y + 0.8, c[1]]; CAM.zoom = CAM.zoomT = +(P.zoom || 1.5);
    const sel = (k) => { for (let n = 0; n < 3 && G.slots[G.activeSlot] !== k; n++) tap('KeyE'); };
    sel(id); yield 0.4; click();
    st.result.log = [];
    for (let i = 0; i < 40; i++) { yield 0.1; st.result.log.push([+G.time.toFixed(2), tgt.burn ? 1 : 0, +(tgt.slowT || 0).toFixed(2), +(tgt.pushT || 0).toFixed(2), +tgt.x.toFixed(2), +tgt.z.toFixed(2)]); if (fx === 'boss' && i === 12) { sel('ice'); click(); } if (fx === 'boss' && i === 25) { sel('wind'); click(); } }
  }, () => { if (tgt && !tgt.dead) aimAt(tgt.x, G.hero.y + 0.6, tgt.z); });
}
function trapShowReel() {
  const kind = G.params.trap || 'spikes';
  return scriptReel('trapshow', function* (st) {
    const t = G.traps.find((x) => x.kind === kind); if (!t) { st.check(false, `no ${kind} trap`); return; }
    const P = trapPlan(t);
    stage({ x: P.cx - P.d.x * P.start, z: P.cz - P.d.z * P.start, yaw: Math.atan2(P.d.x, P.d.z) });
    CAM.lock = [P.cx, G.hero.y + 0.8, P.cz]; CAM.zoom = CAM.zoomT = +(G.params.zoom || 1.3);
    alignTrap(t, G.time + 1.0);                                   // telegraph starts at t + 1 s
    yield 0.3;
    yield { until: P.ready, max: 10, name: 'ready' };
    st.result.rollAt = +G.time.toFixed(3);
    setKeys(P.d.keys); tap('Space');
    for (let k = 0; k < 150; k++) {                       // roll, then walk on until clear (stop short of the next vent)
      yield 1 / 120;
      if (k > 16 && kind === 'boulders' && G.hero.state !== 'roll') break;
      if (k > 16 && kind !== 'boulders' && (G.hero.x - P.cx) * P.d.x + (G.hero.z - P.cz) * P.d.z > Math.max(P.start, 1.5)) break;
    }
    setKeys(new Set()); yield 2;
  });
}

/** hurtshow: the hero runs along the road and a (frozen-AI) skeleton archer looses one led shot that lands on it,
 * for frame strips of the run cycle, the archer's aim/loose and the hero's hurt reaction (round 2, M9). */
function hurtShowReel() {
  let archer = null;
  return scriptReel('hurtshow', function* (st) {
    const lane = findLane(), at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat];
    stage({ x: lane.x, z: lane.z, yaw: lane.yaw });
    CAM.zoom = CAM.zoomT = +(G.params.zoom || 1.6);
    try { window.__mon.freeze(true); } catch (e) { /* no window */ }
    archer = spawnMonster('archer', ...at(7, 6), { noAppear: true }); archer.noDrops = true; archer.yOff = 0;
    const h = G.hero, run = dir8(lane.ux, lane.uz);
    setKeys(run.keys);
    yield 0.3;
    archer.st = 'aim'; archer.stT = 0;
    for (let k = 0; k < 72; k++) { archer.yaw = Math.atan2(h.x - archer.x, h.z - archer.z); archer.aimX = h.x; archer.aimZ = h.z; archer.aimY = h.y + 1; archer.stT += 1 / 120; yield 1 / 120; }
    archer.st = 'loose'; archer.stT = 0;
    const x = archer.x + Math.sin(archer.yaw) * 0.4, z = archer.z + Math.cos(archer.yaw) * 0.4, y = archer.y + 1.25;
    const T = Math.hypot(h.x - x, h.z - z) / 17, tx = h.x + h.vx * T, tz = h.z + h.vz * T, l = Math.hypot(tx - x, tz - z) || 1;
    spawnProjectile({ kind: 'enemyArrow', owner: 'enemy', x, y, z, dirX: (tx - x) / l, dirZ: (tz - z) / l, speed: 17, vy: (h.y + 1.0 - y) / l * 17, dmg: 9, r: 0.12, range: 22, dropAfter: 15, knock: 3, tint: [0.55, 0.45, 0.6], life: 3 });
    for (let k = 0; k < 36; k++) { archer.stT += 1 / 120; yield 1 / 120; }
    archer.st = 'recover'; archer.stT = 0;
    yield 0.4; setKeys(new Set());
    yield 1.2;
    st.check(G.stats.hurts >= 1, `hero hurt by the shot (${G.stats.hurts})`);
    try { window.__mon.freeze(false); } catch (e) { /* no window */ }
  });
}

// ------------------------------------------------------------------------------------------- balance
/**
 * balance: one encounter per monster kind (3 of a kind; the golem alone in its court) fought with each skill alone
 * (slot = that skill, power 0, a hero with 10 000 HP so hits still knock back and cancel casts). The bot plays each
 * weapon plainly: the sword closes in and holds the button; the bow keeps 5–8 u, the staff 8–12 u, clicking when free
 * with a small lead. Logs time-to-kill (game seconds) and damage taken per kind × skill: result.table[kind][skill] =
 * { ttk, taken, hits }; result.best[kind] = the fastest skill. `&kinds=` / `&sks=` narrow the matrix.
 */
/** Normal dodging for the balance bot: the golem's rings, slam and boulders (threatHint), a wisp's static charge, a
 * goblin's raised club, a bat's dive line and enemy shots about to land. → true when it took the steering. */
function evade(h) {
  const roll = () => { if (h.state !== 'roll' && h.rollCd <= 0) tap('Space'); };
  if (dodgeStep(h, (dx, dz) => setKeys(dx || dz ? dir8(dx, dz).keys : new Set()), tap)) return true;
  for (const m of G.monsters) {
    if (m.dead) continue;
    const dx = h.x - m.x, dz = h.z - m.z, d = Math.hypot(dx, dz) || 1;
    if (m.staticT > 0 && d < 2.9) { setKeys(dir8(dx, dz).keys); if (m.staticT < 0.18 && d < 2.3) roll(); return true; }
    if (m.kind === 'goblin' && m.st === 'wind' && d < 2.6) { setKeys(dir8(dx, dz).keys); roll(); return true; }
    if (m.kind === 'bat' && m.st === 'dive' && !m.hitDone) { const along = dx * m.ddx + dz * m.ddz, lat = Math.abs(-dx * m.ddz + dz * m.ddx); if (along > 0 && along < 2.6 && lat < 1.0) { setKeys(dir8(-m.ddz, m.ddx).keys); roll(); return true; } }
  }
  for (const p of G.projectiles) {
    if (p.owner !== 'enemy' || p.grounded || p.blocked || p.kind === 'golemBoulder') continue;
    const rx = h.x - p.x, rz = h.z - p.z, v2 = p.vx * p.vx + p.vz * p.vz || 1, tt = (rx * p.vx + rz * p.vz) / v2;
    if (tt > 0 && tt < 0.3) { const cx = rx - p.vx * tt, cz = rz - p.vz * tt; if (Math.hypot(cx, cz) < 0.75) { const l = Math.sqrt(v2); setKeys(dir8(-p.vz / l, p.vx / l).keys); roll(); return true; } }
  }
  return false;
}
function balanceReel() {
  const P = G.params;
  const kinds = (P.kinds || 'slime,goblin,archer,imp,bat,wisp,golem').split(','), sks = (P.sks || 'sword,bow,fire,ice,wind').split(',');
  let aimPt = null, hold = false;
  const button = (v) => { if (v !== hold) { inputButton(v); hold = v; } };
  return scriptReel('balance', function* (st) {
    const W = G.world, res = st.result; res.table = {}; res.best = {}; res.note = '3 of a kind per encounter, golem alone; ttk in game s, taken = hero HP lost';
    const lane = findLane(), at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat];
    for (const kind of kinds) {
      res.table[kind] = {};
      for (const sk of sks) {
        stage({ power: 0 }); clearDummies();
        for (const m of G.monsters) { m.dead = true; m.noDrops = true; }
        yield 0.05;
        G.slots.length = 0; G.slots.push(sk); G.activeSlot = 0;
        const h = G.hero; h.maxHp = h.hp = 10000;
        const boss = kind === 'golem', group = [];
        if (boss) {
          const A = W.arena; place(A.x + 9, A.z + 1, 0);
          const g = spawnMonster('golem', A.x, A.z, {}); g.noDrops = true; group.push(g);
        } else {
          place(...at(0), lane.yaw);
          for (let k = 0; k < 3; k++) { const q = at(9 + k * 0.8, (k - 1) * 1.6), m = spawnMonster(kind, q[0], q[1], { noAppear: true }); m.noDrops = true; m.aware = true; m.st = 'engage'; m.yOff = 0; m.invulnT = 0; group.push(m); }
        }
        const hp0 = h.hp, t0 = G.time, max = boss ? 150 : 45; let hits = 0;
        const onHit = (e) => { if (group.includes(e.m)) hits++; }; bus.on('hit', onHit);
        const diag = { shots: 0, blocked: {}, grounded: 0, expired: 0 }, onShot = (e) => { if (e.p.owner === 'hero') diag.shots++; }, onBlock = (e) => { if (e.p.owner === 'hero') diag.blocked[e.o.kind] = (diag.blocked[e.o.kind] || 0) + 1; }, onImp = (e) => { if (e.p.owner === 'hero') { if (e.what === 'ground') diag.grounded++; else if (e.what === 'expire') diag.expired++; } };
        bus.on('shot', onShot); bus.on('block', onBlock); bus.on('impact', onImp);
        while (group.some((m) => !m.dead) && G.time - t0 < max) {
          const live = group.filter((m) => !m.dead); let tgt = live[0], td = 1e9;
          for (const m of live) { const d = Math.hypot(m.x - h.x, m.z - h.z); if (d < td) { td = d; tgt = m; } }
          const dx = tgt.x - h.x, dz = tgt.z - h.z, weapon = SKILLS[sk].weapon, free = h.state === 'idle' || h.state === 'run';
          const speed = weapon === 'bow' ? 24 : SPELLS[sk] ? SPELLS[sk].speed : 0, lead = speed ? td / speed : 0;
          aimPt = [tgt.x + (tgt.vx || 0) * lead * 0.8, tgt.z + (tgt.vz || 0) * lead * 0.8];
          if (evade(h)) { button(false); yield 1 / 120; continue; }
          if (weapon === 'sword') {
            if (td > 1.2 + tgt.r) setKeys(dir8(dx, dz).keys); else setKeys(new Set());
            button(td < 1.8 + tgt.r);
          } else {
            const lo = weapon === 'bow' ? 5 : 9, hi = weapon === 'bow' ? 8 : 13;
            if (td > hi) setKeys(dir8(dx, dz).keys); else if (td < lo) { const away = dir8(-dx, -dz); setKeys(W.excess(h.x - dx / td * 1.5, h.z - dz / td * 1.5) < -0.6 ? away.keys : dir8(-dz, dx).keys); } else setKeys(new Set());
            button(false); if (free && td < hi + 3) click();
          }
          yield 1 / 120;
        }
        bus.off('hit', onHit); bus.off('shot', onShot); bus.off('block', onBlock); bus.off('impact', onImp);
        button(false); setKeys(new Set());
        const done = group.every((m) => m.dead), ttk = +(G.time - t0).toFixed(1), left = group.reduce((a, m) => a + (m.dead ? 0 : Math.max(0, m.hp)), 0), tot = group.reduce((a, m) => a + m.maxHp, 0);
        res.table[kind][sk] = { ttk: done ? ttk : null, est: done ? ttk : +(ttk * tot / Math.max(1, tot - left)).toFixed(0), taken: Math.round(hp0 - h.hp), hits, diag: sk !== 'sword' ? diag : undefined };
        st.log.push(`${kind} × ${sk}: ${done ? ttk + ' s' : 'not done, est ' + res.table[kind][sk].est + ' s'}, taken ${Math.round(hp0 - h.hp)}, ${hits} hits`);
        for (const m of G.monsters) { m.dead = true; m.noDrops = true; }
        h.maxHp = 100; h.hp = 100; G.boss = null; yield 0.3;
      }
    }
    // best choice = lowest cost: time-to-kill plus damage taken (10 HP ≈ 1 s: a potion heals 35, the hero has 100)
    res.cost = {}; res.bestByTime = {};
    for (const [kind, row] of Object.entries(res.table)) {
      const c = {}; for (const [k, v] of Object.entries(row)) c[k] = +((v.ttk ?? v.est) + v.taken / 10).toFixed(1);
      res.cost[kind] = c; res.best[kind] = Object.keys(c).sort((a, b) => c[a] - c[b])[0];
      res.bestByTime[kind] = Object.keys(row).sort((a, b) => (row[a].ttk ?? row[a].est) - (row[b].ttk ?? row[b].est))[0];
    }
    const bestSet = new Set(Object.values(res.best)); res.bestSkills = [...bestSet];
    st.check(bestSet.size > 1, `no single skill is the best against every kind (best: ${JSON.stringify(res.best)})`);
    // director's goal (balance pass 2): each family (sword, bow, staff) best against at least one kind; sword ≤ 3 of 7
    const fam = (k) => (k === 'sword' ? 'sword' : k === 'bow' ? 'bow' : 'staff'), famSet = new Set([...bestSet].map(fam));
    const swordRows = Object.values(res.best).filter((k) => k === 'sword').length; res.bestFamilies = [...famSet]; res.swordRows = swordRows;
    if (sks.length >= 5 && kinds.length >= 7) {
      st.check(famSet.size === 3, `every family is the best choice against at least one kind (${res.bestFamilies.join(', ')})`);
      st.check(swordRows <= 3, `the sword is best against ${swordRows} of ${kinds.length} kinds (≤ 3)`);
    }
    st.log.push(`skills never best: ${sks.filter((k) => !bestSet.has(k)).join(', ') || 'none'}`);
    G.slots.length = 0; G.slots.push('sword'); G.activeSlot = 0;
  }, () => { if (aimPt) aimAt(aimPt[0], G.hero.y + 0.6, aimPt[1]); });
}

/** fixshow: one deterministic timeline for the round-2 frame strips; scene start times (game clock) in result.marks:
 * power-4 rings (sword, bow, fire), key-1 cast along the facing vs a click toward the cursor, F pickup at the prompt,
 * fire / ice / whirlwind in flight and at impact. */
function fixShowReel() {
  let aimPt = null;
  return scriptReel('fixshow', function* (st) {
    const lane = findLane(), at = (d, lat = 0) => [lane.x + lane.ux * d + lane.nx * lat, lane.z + lane.uz * d + lane.nz * lat], M = st.result.marks = {};
    const lock = (d, z = 1.25) => { const c = at(d); CAM.lock = [c[0], G.hero.y + 0.8, c[1]]; CAM.zoom = CAM.zoomT = z; };
    const sel = (id) => { if (!G.slots.includes(id)) gainSkill(id); for (let k = 0; k < 3 && G.slots[G.activeSlot] !== id; k++) tap('KeyE'); };
    G.slots.length = 0; G.slots.push('sword', 'bow', 'fire'); G.activeSlot = 0;
    // power-4 rings
    for (const id of ['sword', 'bow', 'fire']) {
      stage({ power: 4, x: lane.x, z: lane.z, yaw: lane.yaw }); sel(id); aimPt = at(10); lock(0, 1.1);
      for (let k = 0; k < 8; k++) { const a = lane.yaw + k / 8 * Math.PI * 2 + 0.2; dummy(lane.x + Math.sin(a) * 3.2, lane.z + Math.cos(a) * 3.2); }
      yield 0.4; M['ring_' + id] = +G.time.toFixed(3); click(); yield id === 'fire' ? 1.6 : 1.1; clearDummies(); yield 0.2;
    }
    // key 1–3 along the facing (assist onto a dummy 15° off) vs a click toward a cursor 90° to the side
    stage({ power: 0, x: lane.x, z: lane.z, yaw: lane.yaw }); sel('sword'); lock(3, 1.3);
    setKeys(dir8(lane.ux, lane.uz).keys); yield 0.3; setKeys(new Set()); yield 0.4;
    { const h = G.hero, fy = Math.atan2(h.facing.x, h.facing.z);
      const d1 = dummy(h.x + Math.sin(fy + 0.26) * 7, h.z + Math.cos(fy + 0.26) * 7, { assist: true });
      aimPt = [h.x + Math.sin(fy + Math.PI / 2) * 6, h.z + Math.cos(fy + Math.PI / 2) * 6]; yield 0.2;
      M.key = +G.time.toFixed(3); tap('Digit2'); yield 0.9;
      M.mouse = +G.time.toFixed(3); sel('bow'); click(); yield 1.0; clearDummies(); }
    // F pickup at the prompt
    stage({ power: 0, x: lane.x, z: lane.z, yaw: lane.yaw }); G.slots.length = 0; G.slots.push('sword', 'bow', 'fire'); G.activeSlot = 0; lock(0.6, 1.5);
    { const h = G.hero; spawnPickup('skill', h.x + lane.ux * 1.2, h.z + lane.uz * 1.2, { skill: 'ice', vx: 0, vz: 0, vy: 0.5 }); }
    M.prompt = +(G.time + 0.6).toFixed(3); yield 1.2; M.take = +G.time.toFixed(3); tap('KeyF'); yield 0.8;
    // fire vs ice vs whirlwind: in flight and at impact on a dummy 9 u ahead
    for (const id of ['fire', 'ice', 'wind']) {
      stage({ power: 0, x: lane.x, z: lane.z, yaw: lane.yaw }); sel(id); aimPt = at(12); lock(4.5, 1.35);
      dummy(...at(9)); yield 0.3; M['cast_' + id] = +G.time.toFixed(3); click(); yield id === 'wind' ? 2.3 : 1.8; clearDummies(); yield 0.3;
    }
    M.end = +G.time.toFixed(3);
  }, () => { if (aimPt) aimAt(aimPt[0], G.hero.y + 0.6, aimPt[1]); });
}

export const SKILL_REELS = { fixshow: fixShowReel,  skills: skillsReel, cover: coverReel, traps: trapsReel, skillshow: skillShowReel, effectshow: effectShowReel, trapshow: trapShowReel, hurtshow: hurtShowReel, balance: balanceReel };

// ------------------------------------------------------------------------------------------- trap sense for bots
/**
 * For the walk bot (and any bot): what to do about traps on the way along the road. Returns null, or
 * { stop: true } (wait at the edge for a safe gap), { dir: [x, z], roll } (sidestep a rolling boulder).
 * Uses what a player can see: trap state (telegraph), the log's position and the boulders on the road.
 */
export function trapAssist() {
  const h = G.hero, W = G.world; if (!h || h.dead) return null;
  const ahead = W.roadAtT(Math.min(1, W.roadT(h.x, h.z) + 3 / W.road.length)); let ix = ahead.x - h.x, iz = ahead.z - h.z; const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
  const px = h.x + ix * 0.9, pz = h.z + iz * 0.9;
  for (const t of G.traps) {
    const s = t.slot;
    if (t.kind === 'boulders') {
      for (const b of t.list) {
        if (b.drop > 0 || !b.dx) continue;
        const rx = h.x - b.x, rz = h.z - b.z, along = rx * b.dx + rz * b.dz, lat = -rx * b.dz + rz * b.dx;
        if (along > -0.5 && along < 8 && Math.abs(lat) < s.radius + h.r + 0.6) {
          const sg = lat >= 0 ? 1 : -1;
          return { dir: [-b.dz * sg, b.dx * sg], roll: along < 2.4 && Math.abs(lat) < s.radius + h.r };
        }
      }
      continue;
    }
    if (dist2(h.x, h.z, s.x, s.z) > 64) continue;
    if (t.kind === 'spikes') {
      const c = Math.cos(s.rot), sn = Math.sin(s.rot), inside = (x, z, m) => { const dx = x - s.x, dz = z - s.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c; return Math.abs(lx) < s.w / 2 + m && Math.abs(lz) < s.d / 2 + m; };
      const rem = s.period - t.u;                                            // idle time left before the next rattle
      if (!inside(h.x, h.z, 0.6) && inside(px, pz, 0.6) && (t.state !== 'idle' || rem < 0.55)) return { stop: true };
    } else if (t.kind === 'fire') {
      const band = (x, z) => { const dx = x - s.x, dz = z - s.z, al = clamp01(dx * s.dirX + dz * s.dirZ, s.length); return Math.hypot(x - (s.x + s.dirX * al), z - (s.z + s.dirZ * al)) < 0.55 + h.r + 0.3; };
      const rem = s.every - 0.7 - t.u;
      if (!band(h.x, h.z) && band(px, pz) && (t.state !== 'idle' || rem < 0.5)) return { stop: true };
    } else if (t.kind === 'log') {
      const dx = h.x - s.x, dz = h.z - s.z, along = dx * s.axisX + dz * s.axisZ, lat = dx * t.nx + dz * t.nz;
      if (Math.abs(lat) > 3.2 || Math.abs(along) < 2.75 || Math.abs(along) > 3.8) continue;
      const sh = Math.sign(along), ax = t.Lr * Math.sin(t.theta);
      const toward = (ix * s.axisX + iz * s.axisZ) * sh < 0;                  // walking into the swing zone
      if (toward && !(ax * sh < -0.3 && t.omega * sh < 0)) return { stop: true };
    }
  }
  return null;
}
const clamp01 = (v, max) => (v < 0 ? 0 : v > max ? max : v);
