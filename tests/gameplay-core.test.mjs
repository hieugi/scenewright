// Tests for scenewright-gameplay game-core.js: time stepping, event bus, save store, input timing, combat tokens, creatures,
// grid routes, determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDt, fixedStepper, createBus, createSaveStore, createActionBuffer, createJumpTimers, createAttackTokens,
  surroundSlots, pickTarget, creatureReact, fleeTarget, gridAStar, stringPull, mulberry32, hashCell,
} from '../plugin/scenewright/skills/scenewright-gameplay/templates/game-core.js';

const memStorage = () => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const manualTimers = () => {
  const q = [];
  return { q, schedule: (fn) => { q.push(fn); return q.length; }, cancel: () => { q.length = 0; }, run: () => { const f = q.splice(0); f.forEach((fn) => fn()); } };
};

test('clampDt: negative, NaN and long frames', () => {
  assert.equal(clampDt(-0.01), 0);
  assert.equal(clampDt(NaN), 0);
  assert.equal(clampDt(0.5), 0.05);
  assert.equal(clampDt(0.016), 0.016);
});

test('fixedStepper: same number of steps whatever the frame split', () => {
  const run = (frames) => { const s = fixedStepper(1 / 120); let n = 0; for (const f of frames) s.step(f, () => n++); return n; };
  assert.equal(run(Array(60).fill(1 / 60)), run(Array(120).fill(1 / 120)));
  const s = fixedStepper(1 / 120, 8); let n = 0; s.step(10, () => n++);
  assert.ok(n <= 8, 'a long stall never runs more than maxSteps');
});

test('bus: a throwing handler does not stop the others; once fires once', () => {
  const errs = [];
  const bus = createBus({ onError: (n) => errs.push(n) });
  const got = [];
  bus.on('hit', () => { throw new Error('boom'); });
  bus.on('hit', (p) => got.push(p));
  bus.once('hit', (p) => got.push('once' + p));
  bus.emit('hit', 1); bus.emit('hit', 2);
  assert.deepEqual(got, [1, 'once1', 2]);
  assert.deepEqual(errs, ['hit', 'hit']);
});

test('save: debounced write, flush, reload known sections only', () => {
  const storage = memStorage(), tm = manualTimers();
  const blank = () => ({ cells: {}, items: {}, settings: { volume: 1 } });
  const a = createSaveStore({ key: 'g:seed1', version: 2, blank, storage, schedule: tm.schedule, cancel: tm.cancel });
  a.data.cells['0,0'] = 1; a.touch(); a.touch();
  assert.equal(tm.q.length, 1, 'one scheduled write for many touches');
  assert.equal(storage.getItem(a.key), null);
  tm.run();
  assert.ok(storage.getItem(a.key));
  // an older build wrote an extra section and a wrong-typed one
  storage.setItem(a.key, JSON.stringify({ cells: { '1,1': 1 }, stamps: { x: 1 }, settings: 'oops' }));
  const b = createSaveStore({ key: 'g:seed1', version: 2, blank, storage });
  assert.deepEqual(b.data.cells, { '1,1': 1 });
  assert.equal(b.data.stamps, undefined, 'unknown section dropped');
  assert.deepEqual(b.data.settings, { volume: 1 }, 'wrong type keeps the default');
  assert.equal(b.status, 'loaded');
});

test('save: corrupt storage starts fresh; persist=false never writes', () => {
  const storage = memStorage();
  storage.setItem('g:v1', '{not json');
  const s = createSaveStore({ key: 'g', blank: () => ({ a: {} }), storage });
  assert.equal(s.status, 'corrupt'); assert.deepEqual(s.data, { a: {} });
  const shot = createSaveStore({ key: 'h', blank: () => ({ a: {} }), storage, persist: false });
  shot.data.a.x = 1; shot.touch(); assert.equal(shot.flush(), false);
  assert.equal(storage.getItem('h:v1'), null);
});

test('save: quota error drops heavy sections first', () => {
  const storage = memStorage();
  storage.setItem = (k, v) => { if (v.length > 40) throw new Error('quota'); storage.m.set(k, v); };
  const events = [];
  const s = createSaveStore({ key: 'q', blank: () => ({ thumbs: [], core: {} }), storage, heavy: ['thumbs'], onEvent: (e) => events.push(e) });
  s.data.thumbs = ['x'.repeat(200)]; s.data.core = { lvl: 3 }; s.touch();
  assert.equal(s.flush(), true);
  assert.deepEqual(JSON.parse(storage.getItem('q:v1')), { thumbs: [], core: { lvl: 3 } });
  assert.deepEqual(events, ['save:trimmed']);
});

test('action buffer: window in game time, consumed once, tap vs hold', () => {
  const b = createActionBuffer({ window: 0.45, holdAfter: 0.22 });
  b.press('attack', 10);
  assert.equal(b.consume('attack', 10.3), true);
  assert.equal(b.consume('attack', 10.31), false, 'consumed once');
  b.press('attack', 20);
  assert.equal(b.consume('attack', 20.5), false, 'outside the window');
  b.press('heavy', 30); assert.equal(b.release('heavy', 30.1), 'tap');
  b.press('heavy', 31); assert.equal(b.held('heavy', 31.3), true); assert.equal(b.release('heavy', 31.3), 'hold');
});

test('jump timers: coyote time, buffered landing jump, one jump per contact', () => {
  const j = createJumpTimers({ coyote: 0.12, buffer: 0.12 });
  j.update(true, 1.0); j.update(false, 1.05); j.pressJump(1.1);
  assert.equal(j.tryJump(1.1), true, 'inside coyote time');
  j.pressJump(1.15); assert.equal(j.tryJump(1.15), false, 'no double jump from one contact');
  j.pressJump(2.0); j.update(true, 2.08);
  assert.equal(j.tryJump(2.08), true, 'buffered press fires on landing');
  j.update(false, 3.0); j.pressJump(3.3); assert.equal(j.tryJump(3.3), false, 'too late after the ledge');
});

test('attack tokens: never more than one melee attacker; cooldown after release', () => {
  const tok = createAttackTokens({ rng: () => 0 });
  let t = 0, maxActive = 0;
  const ids = ['a', 'b', 'c', 'd'];
  for (let step = 0; step < 400; step++, t += 0.05) {
    for (const id of ids) if (tok.request('melee', id, t)) { maxActive = Math.max(maxActive, tok.active('melee')); if (step % 7 === 0) tok.release('melee', id, t); }
  }
  assert.equal(maxActive, 1);
  const t2 = createAttackTokens({ rng: () => 0 });
  assert.ok(t2.request('melee', 'a', 0)); t2.release('melee', 'a', 0);
  assert.equal(t2.request('melee', 'b', 0.2), false, 'still cooling down (0.35 s)');
  assert.equal(t2.request('melee', 'b', 0.4), true);
});

test('surround slots: neighbours end at least minSep apart', () => {
  const out = surroundSlots([0, 0.05, 0.1, 0.12], 0.8, 30);
  const s = out.slice().sort((a, b) => a - b);
  for (let i = 0; i < s.length; i++) {
    let gap = (s[(i + 1) % s.length] - s[i]); if (i === s.length - 1) gap += 2 * Math.PI;
    assert.ok(gap >= 0.8 - 1e-3, 'gap ' + gap);
  }
});

test('pickTarget: the current target wins a near tie', () => {
  const t = pickTarget([{ id: 'a', dist: 4, angle: 0.1, current: true }, { id: 'b', dist: 3.5, angle: 0.1 }]);
  assert.equal(t.id, 'a');
});

test('creatures: shy freezes then flees; peck scatters; grazers rarely walk at night', () => {
  let r = creatureReact('shy', { state: 'idle', t: 0, dur: 5 }, 2.0, { rnd: () => 0.5 });
  assert.equal(r.state, 'freeze'); assert.ok(r.dur >= 0.35 && r.dur <= 0.75);
  r = creatureReact('shy', { state: 'freeze', t: 1, dur: r.dur }, 2.0);
  assert.equal(r.state, 'flee');
  assert.equal(creatureReact('peck', { state: 'idle', t: 0, dur: 2 }, 0.5).state, 'flee');
  const rnd = mulberry32(3); let walks = 0;
  for (let i = 0; i < 1000; i++) if (creatureReact('graze', { state: 'idle', t: 9, dur: 1 }, 10, { night: true, rnd }).state === 'walk') walks++;
  assert.ok(walks < 80, 'walks at night ' + walks);
});

test('fleeTarget: tries widening angles, null when cornered', () => {
  const free = fleeTarget(0, 0, -1, 0, 2, () => true);
  assert.ok(free.x > 1.9 && Math.abs(free.z) < 1e-9, 'straight away first');
  const wallAhead = fleeTarget(0, 0, -1, 0, 2, (x) => x < 0.9);
  assert.ok(wallAhead && wallAhead.x < 0.9);
  assert.equal(fleeTarget(0, 0, -1, 0, 2, () => false), null);
});

test('gridAStar: valid path round a wall, no corner cutting, fallback to nearest', () => {
  const W = 20, H = 20, wall = (x, z) => !(x === 10 && z < 15);
  const p = gridAStar(W, H, wall, [2, 2], [18, 2]);
  assert.deepEqual(p[0], [2, 2]); assert.deepEqual(p.at(-1), [18, 2]);
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    assert.ok(Math.abs(ax - bx) <= 1 && Math.abs(az - bz) <= 1);
    assert.ok(wall(bx, bz));
    if (ax !== bx && az !== bz) assert.ok(wall(bx, az) && wall(ax, bz), 'no corner cut');
  }
  const ring = (x, z) => !(Math.max(Math.abs(x - 15), Math.abs(z - 15)) === 2);
  const near = gridAStar(W, H, ring, [2, 2], [15, 15]);
  assert.ok(near && near.length > 3, 'walks as close as it can');
  assert.equal(gridAStar(W, H, ring, [12, 12], [15, 15], { minGain: 3 }), null, 'no real gain -> null');
  const pulled = stringPull(p, ([ax, az], [bx, bz]) => { for (let k = 0; k <= 20; k++) { const x = Math.round(ax + (bx - ax) * k / 20), z = Math.round(az + (bz - az) * k / 20); if (!wall(x, z)) return false; } return true; });
  assert.ok(pulled.length < p.length && pulled.length >= 3);
});

test('determinism: hashCell and mulberry32 are stable', () => {
  assert.equal(hashCell(7, 3, -4), hashCell(7, 3, -4));
  assert.notEqual(hashCell(7, 3, -4), hashCell(7, -4, 3));
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('gridAStar: a per-cell cost makes the route go round a costly band (a bridge beats wading)', () => {
  const W = 21, H = 11, open = () => true, river = (x, z) => (z === 5 && x !== 6 ? 8 : 1);
  const dry = gridAStar(W, H, open, [2, 1], [2, 9]);
  assert.ok(dry.some(([, z]) => z === 5) && dry.length <= 10, 'straight across without cost');
  const p = gridAStar(W, H, open, [2, 1], [2, 9], { cost: river });
  const cross = p.find(([, z]) => z === 5);
  assert.equal(cross[0], 6, 'crosses at the nearby bridge column');
  const far = gridAStar(W, H, open, [2, 1], [2, 9], { cost: (x, z) => (z === 5 && x !== 20 ? 1.5 : 1) });
  assert.notEqual(far.find(([, z]) => z === 5)[0], 20, 'a cheap ford is waded instead of a long detour');
});
