// Tests for scenewright-procedural templates/sfx-governor.js (token bucket, ducking, voice stealing, gestures, spacing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SfxGovernor, SpacedQueue } from '../plugin/scenewright/skills/scenewright-procedural/templates/sfx-governor.js';

const clock = () => { const c = { t: 0, now: () => c.t }; return c; };
const seq = () => { let s = 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

test('a flood of 200 events in one second starts at most burst + rate sounds', () => {
  const c = clock(), g = new SfxGovernor({ now: c.now, rng: seq(), minSpacing: 0 });
  let n = 0; for (let i = 0; i < 200; i++) { c.t = i / 200; if (g.request({ name: 'step', dur: 0.05 })) n++; }
  assert.ok(n <= 8 + 24 + 1 && n >= 20, `started ${n}`);
});

test('detail sounds cannot use the reserve; main sounds can', () => {
  const c = clock(), g = new SfxGovernor({ now: c.now, rng: seq(), burst: 4, reserve: 3, detailCost: 1, minSpacing: 0 });
  assert.ok(g.request({ name: 'grain', detail: true }));
  assert.equal(g.request({ name: 'grain2', detail: true }), null);
  assert.ok(g.request({ name: 'land' }));
});

test('overlapping voices are ducked by 1/sqrt(1 + k·active)', () => {
  const c = clock(), g = new SfxGovernor({ now: c.now, rng: seq(), minSpacing: 0 });
  const a = g.request({ name: 'a', gain: 1, dur: 1 }), b = g.request({ name: 'b', gain: 1, dur: 1 });
  assert.equal(a.gain, 1); assert.ok(Math.abs(b.gain - 1 / Math.sqrt(1.35)) < 1e-9);
});

test('full voices: the quietest is stolen, a quieter request is dropped', () => {
  const c = clock(), g = new SfxGovernor({ now: c.now, rng: seq(), maxVoices: 2, minSpacing: 0, duckK: 0 });
  g.request({ name: 'a', gain: 0.2, dur: 5 }); g.request({ name: 'b', gain: 0.8, dur: 5 });
  assert.equal(g.request({ name: 'c', gain: 0.1, dur: 5 }), null);
  const d = g.request({ name: 'd', gain: 0.5, dur: 5 });
  assert.equal(d.steal, 1);
});

test('one gesture = one sound; same name too close is dropped; jitter ≤ one frame', () => {
  const c = clock(), g = new SfxGovernor({ now: c.now, rng: seq() });
  const a = g.request({ name: 'flap', gesture: 'tile:3:4' });
  assert.ok(a && a.delay >= 0 && a.delay <= 1 / 60);
  c.t = 0.05; assert.equal(g.request({ name: 'flap2', gesture: 'tile:3:4' }), null);
  c.t = 0.07; assert.equal(g.request({ name: 'flap', gesture: 'x' }) !== null, true);
  c.t = 0.08; assert.equal(g.request({ name: 'flap', gesture: 'y' }), null);   // 10 ms after the last 'flap'
});

test('variants never repeat twice in a row', () => {
  const g = new SfxGovernor({ rng: seq() }); let last = -1;
  for (let i = 0; i < 200; i++) { const v = g.pickVariant('hit', 4); assert.notEqual(v, last); assert.ok(v >= 0 && v < 4); last = v; }
});

test('spaced queue: one start per spacing, loudest first, stale items dropped', () => {
  const c = clock(), q = new SpacedQueue({ now: c.now, spacing: 0.5, maxWait: 1 });
  q.push({ id: 'a', gain: 0.3 }); q.push({ id: 'b', gain: 0.9 });
  assert.equal(q.poll().id, 'b');
  c.t = 0.2; assert.equal(q.poll(), null);
  c.t = 0.6; const a = q.poll(); assert.equal(a.id, 'a'); assert.ok(a.gain < 0.3);
  q.push({ id: 'c' }); c.t = 2.0; assert.equal(q.poll(), null);
});
