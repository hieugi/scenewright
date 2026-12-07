// Tests for plugin/scenewright/skills/scenewright-procedural/templates/wind-field.js — run: node --test "tests/*.test.mjs"
// Checks: zero wind = rest pose, the bend keeps the mean of the load, the gust lags and recoils past rest, loops,
// stable per-ID traits, exact inverse map, normals stay unit and perpendicular to deformed tangents, the velocity
// field keeps its mean, and the GLSL chunk exposes the same functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../plugin/scenewright/skills/scenewright-procedural/templates/wind-field.js';

const { v3 } = W;
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);
const closeV = (a, b, eps, msg) => a.forEach((x, i) => close(x, b[i], eps, msg));

test('zero strength or zero period gives the rest pose', () => {
  assert.deepEqual(W.gustResponse(1.3, 5, 0), { bend: 0, twist: 0, flex: 0 });
  assert.deepEqual(W.gustResponse(1.3, 0, 1), { bend: 0, twist: 0, flex: 0 });
  assert.deepEqual(W.instanceGust(2.0, 5, 0, [3, 0, 4], [0.1, 0, 0], 7), { bend: 0, twist: 0, flex: 0 });
  const F = W.windFrame([0, 1, 0], [1, 0, 0]);
  const p = [0.2, 0.7, -0.1], n = v3.norm([0.3, 0.2, 0.9]);
  assert.deepEqual(W.windDeform(p, [0, 0, 0], F, 1, [0, 0]), p);
  assert.deepEqual(W.windDeformNormal(p, n, [0, 0, 0], F, 1, [0, 0]), n);
});

test('time-average of the bend equals the average load (35/128 × strength)', () => {
  for (const s of [0.3, 1]) {
    let sum = 0; const N = 4000;
    for (let i = 0; i < N; i++) sum += W.gustResponse((i / N) * 5, 5, s).bend;
    close(sum / N, (35 / 128) * s, 1e-9, 'mean bend');
  }
});

test('the bend lags the gust, overshoots it and recoils past rest after it drops', () => {
  const P = 5, N = 2000; let peakT = 0, peak = -1, minT = 0, min = 1;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * P, b = W.gustResponse(t, P, 1).bend;
    if (b > peak) { peak = b; peakT = t; }
    if (b < min) { min = b; minT = t; }
  }
  assert.ok(peakT > P / 2, `peak at ${peakT} should come after the load peak at ${P / 2}`);
  assert.ok(peak > 1, 'a flexible plant overshoots the static bend');
  assert.ok(min < -0.05, `recoil past rest expected, min bend ${min}`);
  assert.ok(minT > peakT, 'recoil comes after the peak');
  // a stiff spring (high natural frequency) follows the load closely: little lag and little recoil
  const stiff = (t) => W.gustResponse(t, P, 1, 0, { natural: 40 }).bend;
  for (let i = 0; i < 50; i++) { const t = (i / 50) * P; close(stiff(t), W.gustLoad(t, P), 0.02, 'stiff follows load'); }
});

test('loops: one period for the response, three periods for an instance', () => {
  for (const t of [0.1, 1.7, 3.3]) {
    const a = W.gustResponse(t, 5, 0.8, 1.1), b = W.gustResponse(t + 5, 5, 0.8, 1.1);
    close(a.bend, b.bend, 1e-9); close(a.twist, b.twist, 1e-9); close(a.flex, b.flex, 1e-9);
    const c = W.instanceGust(t, 5, 0.9, [4, 0, -2], [1 / 12, 0, 0], 42), d = W.instanceGust(t + 15, 5, 0.9, [4, 0, -2], [1 / 12, 0, 0], 42);
    close(c.bend, d.bend, 1e-9); close(c.twist, d.twist, 1e-9);
  }
});

test('gust fronts travel downwind at wavelength / period', () => {
  // an anchor 6 units downwind with 12-unit fronts and a 5 s period feels the same gust 2.5 s later
  const a = W.instanceGust(1.0, 5, 1, [0, 0, 0], [1 / 12, 0, 0], 3), b = W.instanceGust(3.5, 5, 1, [6, 0, 0], [1 / 12, 0, 0], 3);
  close(a.bend, b.bend, 1e-9);
});

test('traits are deterministic, in [0,1) and differ across IDs', () => {
  assert.equal(W.windTrait(17, 2), W.windTrait(17, 2));
  let sum = 0; const seen = new Set();
  for (let id = 0; id < 5000; id++) { const v = W.windTrait(id, 1); assert.ok(v >= 0 && v < 1); sum += v; seen.add(v); }
  close(sum / 5000, 0.5, 0.02, 'uniform mean');
  assert.ok(seen.size > 4900);
});

test('windRestPoint inverts windDeform exactly; the root stays fixed', () => {
  const F = W.windFrame([0.1, 1, 0], [1, 0, 0.3]), anchor = [1, 2, 3], pose = [0.35, 0.6];
  for (const p of [[1.1, 2.4, 3.05], [0.9, 3.1, 2.8], [1.3, 4.5, 3.2]]) {
    closeV(W.windRestPoint(W.windDeform(p, anchor, F, 1.5, pose), anchor, F, 1.5, pose), p, 1e-12, 'round trip');
  }
  closeV(W.windDeform(anchor, anchor, F, 1.5, pose), anchor, 0, 'anchor');
  const below = [1, 1.5, 3]; closeV(W.windDeform(below, anchor, F, 1.5, pose), below, 0, 'behind the anchor');
});

test('deformed normal is unit and perpendicular to the deformed surface tangents', () => {
  const F = W.windFrame([0, 1, 0], [0.6, 0, 0.8]), anchor = [0, 0, 0], span = 1.2, pose = [0.4, 0.9];
  const h = 1e-5;
  for (const [p, n] of [[[0.05, 0.3, 0.02], [0.2, 0.1, 0.97]], [[-0.03, 0.9, 0.04], [1, 0.2, 0]], [[0.02, 1.6, -0.05], [0, 0.3, 1]]]) {
    const nn = v3.norm(n);
    // two rest tangents perpendicular to the rest normal
    const t1 = v3.norm(v3.cross(nn, [0.3, 0.5, 0.8])), t2 = v3.cross(nn, t1);
    const nd = W.windDeformNormal(p, nn, anchor, F, span, pose);
    close(Math.hypot(...nd), 1, 1e-12, 'unit');
    for (const t of [t1, t2]) {
      const a = W.windDeform(v3.add(p, v3.scale(t, h)), anchor, F, span, pose);
      const b = W.windDeform(v3.sub(p, v3.scale(t, h)), anchor, F, span, pose);
      const td = v3.norm(v3.sub(a, b));
      close(v3.dot(nd, td), 0, 1e-6, 'perpendicular');
    }
  }
});

test('march scale is 1 at rest and shrinks with bend and twist', () => {
  assert.equal(W.windMarchScale(0.3, 1, [0, 0]), 1);
  const a = W.windMarchScale(0.3, 1, [0.2, 0]), b = W.windMarchScale(0.3, 1, [0.2, 0.8]);
  assert.ok(a < 1 && b < a && b > 0);
});

test('wind velocity keeps its mean over three periods; calm is calm; advection matches steady flow', () => {
  const field = { meanVelocity: [2, 0, 0.5], up: [0, 1, 0], period: 5, wavelength: 12, gustiness: 0.8, eddies: 0.6 };
  const p = [3, 1, -2]; let s = [0, 0, 0]; const N = 6000;
  for (let i = 0; i < N; i++) s = v3.add(s, W.windVelocity(field, p, (i / N) * 15));
  closeV(v3.scale(s, 1 / N), field.meanVelocity, 1e-6, 'mean velocity');
  assert.deepEqual(W.windVelocity({ ...field, meanVelocity: [0, 0, 0] }, p, 2), [0, 0, 0]);
  const steady = { ...field, gustiness: 0, eddies: 0 };
  closeV(W.windAdvect(steady, p, 1, 0.1), v3.add(p, v3.scale(field.meanVelocity, 0.1)), 1e-12, 'steady advect');
  const back = W.windAdvect(field, W.windAdvect(field, p, 2, 0.02), 2.02, -0.02);
  closeV(back, p, 1e-5, 'forward then back');
});

test('GLSL chunk defines the same functions', () => {
  for (const name of ['windGustResponse', 'windInstanceGust', 'windTrait', 'windFrame', 'windDeform', 'windDeformNormal',
    'windRestPoint', 'windMarchScale', 'windVelocity', 'windAdvect']) {
    assert.match(W.WIND_FIELD_GLSL, new RegExp(`\\b${name}\\(`), name);
  }
  assert.doesNotMatch(W.WIND_FIELD_GLSL, /uniform /, 'the chunk owns no uniforms');
});
