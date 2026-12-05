// Tests for the instance pool logic used by scenewright-procedural (perf-scale.md §13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, copyRows, lodWeight, lodHysteresis } from '../plugin/scenewright/skills/scenewright-procedural/templates/pool.js';

const cam = (x, z, fx = 0, fz = 1) => ({ x, z, fx, fz });

test('items beyond maxDist and outside the wedge are dropped; near ones are kept', () => {
  const p = createPool({ cell: 10, maxDist: 100, shadowDist: 50, halfAngleDeg: 60, keepRadius: 5 });
  const ahead = p.add(0, 30), behind = p.add(0, -30), tooFar = p.add(0, 150), closeBehind = p.add(0, -3);
  const r = p.repack(cam(0, 0));
  const got = Array.from(r.order.slice(0, r.count));
  assert.ok(got.includes(ahead));
  assert.ok(got.includes(closeBehind));
  assert.ok(!got.includes(behind));
  assert.ok(!got.includes(tooFar));
});

test('casters within shadowDist form a near-to-far prefix, the rest follows near-to-far', () => {
  const p = createPool({ cell: 8, maxDist: 200, shadowDist: 60, halfAngleDeg: 89 });
  const a = p.add(0, 40), b = p.add(0, 10), c = p.add(0, 20, false), d = p.add(0, 100), e = p.add(0, 55);
  const r = p.repack(cam(0, 0));
  assert.equal(r.shadowCount, 3);
  assert.deepEqual(Array.from(r.order.slice(0, r.shadowCount)), [b, a, e]);
  assert.deepEqual(Array.from(r.order.slice(r.shadowCount, r.count)), [c, d]);
});

test('empty result has count 0 (mesh goes invisible, nothing uploaded)', () => {
  const p = createPool({ maxDist: 50 });
  p.add(500, 500);
  const r = p.repack(cam(0, 0));
  assert.equal(r.count, 0);
  assert.equal(r.shadowCount, 0);
});

test('repack is needed after a move or a turn, not for small changes', () => {
  const p = createPool({ maxDist: 400, repackTurnDeg: 20 }); // move threshold = 8 m
  p.add(0, 10);
  assert.ok(p.needsRepack(cam(0, 0)));
  p.repack(cam(0, 0));
  assert.ok(!p.needsRepack(cam(3, 3)));
  assert.ok(p.needsRepack(cam(10, 0)));
  const a = (25 * Math.PI) / 180;
  assert.ok(p.needsRepack(cam(0, 0, Math.sin(a), Math.cos(a))));
});

test('copyRows copies rows in order', () => {
  const src = new Float32Array([0, 0, 1, 1, 2, 2]), dst = new Float32Array(4);
  copyRows(new Uint32Array([2, 0]), 2, src, dst, 2);
  assert.deepEqual(Array.from(dst), [2, 2, 0, 0]);
});

test('lodWeight: complementary band around the switch distance', () => {
  assert.equal(lodWeight(100, 200), 1);
  assert.equal(lodWeight(300, 200), 0);
  assert.ok(Math.abs(lodWeight(200, 200) - 0.5) < 1e-9);
  assert.ok(Math.abs(lodWeight(50, 50, 0.08, 10) - 0.5) < 1e-9); // band never narrower than minBand
});

test('lodHysteresis does not flip back and forth around the switch distance', () => {
  let L = 0;
  for (const d of [640, 655, 670, 645, 692, 680, 660, 649]) L = lodHysteresis(L, d, 650, 40);
  assert.equal(L, 0);
  L = lodHysteresis(0, 691, 650, 40);
  assert.equal(L, 1);
  assert.equal(lodHysteresis(L, 660, 650, 40), 1);
});
