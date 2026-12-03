// Tests for scenewright-animation templates/motion-feel.js (gait from distance, hinge spring, CSS easing, pendulum,
// time-scale stack, stable quaternion blending).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeGait, gaitAdvance, gaitSettle, gaitLegs, makeHinge, hingeRaise, hingeFold, hingeStep, cssLinear, hingeCurve,
  makeSettle, settleStep, makePendulum, pendulumStep, pendulumKick, TimeScaleStack, qBlendStable,
} from '../plugin/scenewright/skills/scenewright-animation/templates/motion-feel.js';

test('gait: phase follows distance, one footstep per step length, none when blocked', () => {
  const g = makeGait(); let steps = [];
  for (let i = 0; i < 100; i++) steps.push(...gaitAdvance(g, 0.04, 0.5));   // 4 m at 0.5 m per step
  assert.equal(steps.length, 8);
  assert.deepEqual(steps.slice(0, 2), ['R', 'L']);
  const before = g.phase;
  for (let i = 0; i < 50; i++) assert.equal(gaitAdvance(g, 0, 0.5).length, 0); // pushing against a wall
  assert.equal(g.phase, before);
});

test('gait: settling eases to stance without a footstep', () => {
  const g = makeGait(); gaitAdvance(g, 0.3, 0.5);           // phase 0.6π, mid-step
  for (let i = 0; i < 60; i++) gaitSettle(g, 1 / 60);
  assert.ok(Math.abs(g.phase - Math.PI) < 1e-3);
  assert.equal(g.stepCount, 0);
});

test('gait: stance leg moves linearly with distance (constant ground speed)', () => {
  const a = gaitLegs(0.1 * Math.PI).L, b = gaitLegs(0.2 * Math.PI).L, c = gaitLegs(0.3 * Math.PI).L;
  assert.ok(Math.abs((a - b) - (b - c)) < 1e-9);
});

test('hinge: rises with a small overshoot and is still by ~1.2 s', () => {
  const h = hingeRaise(makeHinge(0)); const up = Math.PI / 2; let peak = 0;
  for (let i = 0; i < 72; i++) { hingeStep(h, 1 / 60); peak = Math.max(peak, h.a); }
  const over = peak / up - 1;
  assert.ok(over > 0.04 && over < 0.25, `overshoot ${over}`);
  assert.ok(Math.abs(h.a - up) < 0.01 && Math.abs(h.v) < 0.1, `a=${h.a} v=${h.v}`);
});

test('hinge: same motion at any frame rate (fixed substeps)', () => {
  const a = hingeRaise(makeHinge(0)), b = hingeRaise(makeHinge(0));
  for (let i = 0; i < 30; i++) hingeStep(a, 1 / 30);
  for (let i = 0; i < 144; i++) hingeStep(b, 1 / 144);
  assert.ok(Math.abs(a.a - b.a) < 1e-6);
});

test('hinge: folds down with one small bounce and rests at 0', () => {
  const h = makeHinge(Math.PI / 2); hingeFold(h); let bounces = 0, prevV = 0;
  for (let i = 0; i < 240; i++) { hingeStep(h, 1 / 60); if (prevV < 0 && h.v > 0) bounces++; prevV = h.v; }
  assert.equal(h.mode, 'rest'); assert.equal(h.a, 0); assert.ok(bounces <= 1);
});

test('cssLinear: samples a curve into a linear() string', () => {
  const s = cssLinear(t => t, 4);
  assert.equal(s, 'linear(0, 0.25, 0.5, 0.75, 1)');
  const rise = cssLinear(hingeCurve(1), 24);
  assert.match(rise, /^linear\(0, /);
  assert.ok(rise.split(',').some(v => parseFloat(v) > 1), 'the hinge rise overshoots');
});

test('settle spring rocks back past the target once when stopping', () => {
  const s = makeSettle(); s.x = 1;                       // leaning while running, then stop: target 0
  let min = 1; for (let i = 0; i < 120; i++) { settleStep(s, 0, 1 / 60); min = Math.min(min, s.x); }
  assert.ok(min < -0.005 && min > -0.4, `rock-back ${min}`);
  assert.ok(Math.abs(s.x) < 0.02);
});

test('pendulum swings back against acceleration, stays clamped, decays', () => {
  const p = makePendulum();
  for (let i = 0; i < 10; i++) pendulumStep(p, { z: 20 }, 1 / 60);   // strong forward acceleration
  assert.ok(p.x > 0);
  for (let i = 0; i < 600; i++) pendulumStep(p, { z: 0 }, 1 / 60);
  assert.ok(Math.abs(p.x) < 0.01);
  pendulumKick(p); let mx = 0; for (let i = 0; i < 60; i++) { pendulumStep(p, {}, 1 / 60); mx = Math.max(mx, Math.abs(p.x)); }
  assert.ok(mx > 0.03 && mx <= 28 * Math.PI / 180);
});

test('time-scale stack: lowest request wins, eases out, then back to 1', () => {
  const ts = new TimeScaleStack();
  ts.push(0.22, 0.85, 0.05, 0.2);             // perfect-dodge slow-mo
  assert.ok(ts.step(0.1) <= 0.22 + 1e-9);
  ts.hitStop('finisher');                      // 0.05 for 0.12 s
  assert.ok(Math.abs(ts.step(0.01) - 0.05) < 1e-9);
  let s = 0; for (let i = 0; i < 100; i++) s = ts.step(0.02);
  assert.equal(s, 1);
});

test('stable quaternion blend never flips sign between frames', () => {
  const a = [0, 0, 0, 1], b = [0, 0, -0.0001, -1];        // b ≈ a with the opposite sign
  const out = qBlendStable([a, b], [0.5, 0.5], [0, 0, 0, 1]);
  assert.ok(out[3] > 0.99);
});
