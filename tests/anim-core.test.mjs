// Tests for the pure animation math used by scenewright-animation (clip sampling, events, mirroring, two-bone IK, spring
// chains, Verlet cloth).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  qEulerDeg, qRotate, qMul, sampleRot, sampleVec, splineVec, eventsBetween, mirrorPose, twoBoneIK, v3,
  springStep, makeCloth, clothStep, clothPenetrations,
} from '../plugin/scenewright/skills/scenewright-animation/templates/anim-core.js';

const near = (a, b, eps = 1e-3) => a.every((x, i) => Math.abs(x - b[i]) < eps);

test('Euler Z raises a T-pose left arm (+X toward +Y)', () => {
  assert.ok(near(qRotate(qEulerDeg([0, 0, 90]), [1, 0, 0]), [0, 1, 0]));
});

test('Euler negative X swings a hanging limb forward (-Y toward +Z)', () => {
  const v = qRotate(qEulerDeg([-90, 0, 0]), [0, -1, 0]);
  assert.ok(near(v, [0, 0, 1]), JSON.stringify(v));
});

test('Euler order applies Z, then Y, then X', () => {
  const e = [30, 20, 10];
  const manual = qMul(qEulerDeg([30, 0, 0]), qMul(qEulerDeg([0, 20, 0]), qEulerDeg([0, 0, 10])));
  assert.ok(near(qEulerDeg(e), manual, 1e-9));
});

test('sampleRot hits keys exactly and loops back to the first key', () => {
  const keys = [[0, [0, 0, 0]], [0.5, [0, 0, 60]]];
  assert.ok(near(sampleRot(keys, 0.5, 1, true), qEulerDeg([0, 0, 60])));
  assert.ok(near(sampleRot(keys, 1.0, 1, true), qEulerDeg([0, 0, 0])));
  const mid = qRotate(sampleRot(keys, 0.25, 1, true), [1, 0, 0]);
  assert.ok(Math.abs(Math.atan2(mid[1], mid[0]) * 180 / Math.PI - 30) < 0.5, 'smooth ease is symmetric at the middle');
});

test('sampleVec clamps one-shot clips', () => {
  const keys = [[0, [0, 0, 0]], [1, [0, 2, 0]]];
  assert.deepEqual(sampleVec(keys, 5, 1, false), [0, 2, 0]);
  assert.deepEqual(sampleVec(keys, -1, 1, false), [0, 0, 0]);
});

test('eventsBetween fires once per crossing, across loop wraps', () => {
  const ev = [[0.1, 'footL'], [0.6, 'footR']];
  assert.deepEqual(eventsBetween(ev, 0.0, 0.5, 1, true).map(e => e.name), ['footL']);
  assert.deepEqual(eventsBetween(ev, 0.55, 1.15, 1, true).map(e => e.name), ['footR', 'footL']);
  assert.deepEqual(eventsBetween(ev, 0.1, 0.1, 1, true), []);
  assert.deepEqual(eventsBetween(ev, 0.0, 3.0, 1, false).map(e => e.name), ['footL', 'footR']);
});

test('mirrorPose swaps sides and negates Y/Z rotations', () => {
  const m = mirrorPose({ leftUpperArm: [10, 20, -70], spine: [5, 6, 7], 'ear.L_1': [1, 2, 3] });
  assert.deepEqual(m.rightUpperArm, [10, -20, 70]);
  assert.deepEqual(m.spine, [5, -6, -7]);
  assert.deepEqual(m['ear.R_1'], [1, -2, -3]);
});

test('two-bone IK reaches a reachable target and bends toward the pole', () => {
  const a = [0, 0, 0], b = [0.3, 0, 0], c = [0.6, 0, 0];
  const target = [0.35, 0.2, 0.1], pole = [0.3, 0, -1];
  const [qa, qb] = twoBoneIK(a, b, c, target, pole);
  // apply: lower bone first in its own pivot, then the upper rotation about a
  const cLocal = v3.add(b, qRotate(qb, v3.sub(c, b)));
  const b2 = qRotate(qa, b), c2 = qRotate(qa, cLocal);
  assert.ok(v3.len(v3.sub(c2, target)) < 1e-3, `reach error ${v3.len(v3.sub(c2, target))}`);
  assert.ok(Math.abs(v3.len(b2) - 0.3) < 1e-6 && Math.abs(v3.len(v3.sub(c2, b2)) - 0.3) < 1e-6, 'bone lengths kept');
  assert.ok(b2[2] < 0, 'elbow goes toward the pole (-Z)');
});

test('two-bone IK on an unreachable target stays finite and points at it', () => {
  const [qa, qb] = twoBoneIK([0, 0, 0], [0.3, 0, 0], [0.6, 0, 0], [0, 2, 0], [0, 0, -1]);
  const c = qRotate(qa, v3.add([0.3, 0, 0], qRotate(qb, [0.3, 0, 0])));
  assert.ok(c.every(Number.isFinite));
  assert.ok(v3.dot(v3.norm(c), [0, 1, 0]) > 0.99);
});

test('spring chain keeps bone lengths and settles on the animated pose without gravity', () => {
  const heads = [[0, 1, 0], [0, 0.8, 0]], tails = [[0, 0.8, 0], [0, 0.6, 0]], L = [0.2, 0.2];
  const st = { p: [[0.1, 0.8, 0], [0.2, 0.6, 0]], prev: [[0.1, 0.8, 0], [0.2, 0.6, 0]] };
  let out;
  for (let i = 0; i < 400; i++) out = springStep(st, heads, tails, L, { stiffness: 0.5, drag: 0.4, gravity: [0, 0, 0] }, [], 1 / 60);
  assert.ok(Math.abs(v3.len(v3.sub(out[0], heads[0])) - 0.2) < 1e-6);
  assert.ok(v3.len(v3.sub(out[1], [0, 0.6, 0])) < 0.01, JSON.stringify(out[1]));
});

test('spring chain is pushed out of a sphere collider', () => {
  const heads = [[0, 1, 0]], tails = [[0, 0.7, 0]];
  const st = { p: [[0, 0.7, 0]], prev: [[0, 0.7, 0]] };
  const out = springStep(st, heads, tails, [0.3], { gravity: [0, 0, 0], radius: 0 }, [{ c: [0, 0.75, 0.02], r: 0.1 }], 1 / 60);
  assert.ok(v3.len(v3.sub(out[0], [0, 0.75, 0.02])) >= 0.1 - 1e-6);
});

test('cloth hangs under gravity, keeps lengths, stays out of a capsule', () => {
  const cl = makeCloth(4, 12, 0.04, 0.05);
  const anchors = [0, 1, 2, 3].map(i => [i * 0.04, 1.5, 0]);
  for (let k = 0; k < cl.pos.length / 3; k++) {
    const i = k % 4, j = Math.floor(k / 4);
    cl.pos.set([i * 0.04, 1.5, j * 0.05], k * 3); cl.prev.set([i * 0.04, 1.5, j * 0.05], k * 3);
  }
  const caps = [{ a: [-0.5, 1.2, 0.08], b: [0.6, 1.2, 0.08], r: 0.06 }];
  let bad = 0;
  for (let s = 0; s < 600; s++) bad += clothStep(cl, anchors, { iterations: 8, groundY: 0 }, caps, 1 / 120);
  assert.equal(bad, 0);
  const last = (cl.h - 1) * 4 * 3;
  assert.ok(cl.pos[last + 1] < 1.5 - 0.3, 'bottom row fell');
  let worst = 0;
  for (const [a, b, rest] of cl.cons) {
    const d = Math.hypot(cl.pos[b * 3] - cl.pos[a * 3], cl.pos[b * 3 + 1] - cl.pos[a * 3 + 1], cl.pos[b * 3 + 2] - cl.pos[a * 3 + 2]);
    worst = Math.max(worst, Math.abs(d - rest) / rest);
  }
  assert.ok(worst < 0.12, `stretch ${worst}`);
  assert.equal(clothPenetrations(cl, caps), 0);
});

test('spline cycle passes through keys and has no velocity stop at a key', () => {
  const keys = [[0, [0, 0, 0]], [0.25, [10, 0, 0]], [0.5, [20, 0, 0]], [0.75, [10, 0, 0]]];
  assert.ok(Math.abs(splineVec(keys, 0.25, 1, true)[0] - 10) < 1e-9);
  // around the 0.25 key the value keeps increasing at a similar rate (smoothstep would flatten to zero slope)
  const d1 = splineVec(keys, 0.26, 1, true)[0] - splineVec(keys, 0.25, 1, true)[0];
  const d0 = splineVec(keys, 0.25, 1, true)[0] - splineVec(keys, 0.24, 1, true)[0];
  assert.ok(d0 > 0.3 && d1 > 0.3, `${d0} ${d1}`);
  // wraps smoothly: value just before 1.0 approaches the first key
  assert.ok(Math.abs(splineVec(keys, 0.999, 1, true)[0]) < 0.2);
});
