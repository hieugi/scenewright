// Tests for scenewright-procedural templates/physical-timing.js: frequencies from size against closed formulas, a
// simulated nonlinear pendulum measured with measureOscillation() (±2 %), and the damped oscillator's closed form.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  G, pendulumHz, hangingBallHz, rodPendulumHz, deepWaveHz, waveHz, waveSpeed, cantileverHz, scaleHz,
  dampedFree, dampedHz, settleTime, springStep, measureOscillation,
} from '../plugin/scenewright/skills/scenewright-procedural/templates/physical-timing.js';

const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b}`);

test('pendulum: period 2π√(L/g), and four times the length halves the frequency', () => {
  near(1 / pendulumHz(1), 2 * Math.PI * Math.sqrt(1 / G), 1e-12, 'T(1 m)');
  near(pendulumHz(0.11), 1.503, 0.002, '11 cm ≈ 1.5 Hz');
  near(pendulumHz(0.4) / pendulumHz(1.6), 2, 1e-12, 'L ×4');
  assert.throws(() => pendulumHz(0), RangeError);
});

test('hanging ball and rod are slower or faster than a point mass in the right direction', () => {
  assert.ok(hangingBallHz(0.2, 0.08) < pendulumHz(0.2), 'a big ball swings slower');
  near(hangingBallHz(0.2, 0), pendulumHz(0.2), 1e-12, 'radius 0 = point mass');
  near(rodPendulumHz(1), Math.sqrt(1.5 * G) / (2 * Math.PI), 1e-12, 'rod');
  near(rodPendulumHz(1), pendulumHz(2 / 3), 1e-12, 'rod = point mass at 2/3 L');
});

test('water waves: ω² = gk in deep water, slower in shallow water, speed g/ω', () => {
  const lambda = 10, k = 2 * Math.PI / lambda;
  near((2 * Math.PI * deepWaveHz(lambda)) ** 2, G * k, 1e-12, 'ω² = gk');
  near(waveHz(lambda, 1000), deepWaveHz(lambda), 1e-9, 'deep limit');
  assert.ok(waveHz(lambda, 0.5) < deepWaveHz(lambda), 'shallow is slower');
  near(waveSpeed(lambda), G / (2 * Math.PI * deepWaveHz(lambda)), 1e-12, 'c = g/ω');
  near(waveSpeed(lambda, 0.05), Math.sqrt(G * 0.05), 0.01, 'very shallow: c ≈ √(gh)');
});

test('cantilever: twice as tall and twice as thick sways half as fast; scaleHz matches the laws', () => {
  near(cantileverHz(20, 0.4) / cantileverHz(40, 0.8), 2, 1e-12, 'similar trees');
  const f = cantileverHz(20, 0.4);
  assert.ok(f > 0.2 && f < 1, `20 m trunk sways at a few tenths of a Hz, got ${f}`);
  near(scaleHz(pendulumHz(0.3), 0.3, 1.2, -0.5), pendulumHz(1.2), 1e-12, 'pendulum law');
  near(scaleHz(f, 20, 40, -1), cantileverHz(40, 0.8), 1e-12, 'tree law');
});

test('damped oscillator: closed form matches a fine integration; settles and does not overshoot at ζ ≥ 1', () => {
  for (const zeta of [0.05, 0.3, 1, 1.6]) {
    const s = { x: 1, v: 0 };
    for (let i = 1; i <= 240; i++) {
      springStep(s, 0, 1 / 120, { hz: 1.2, zeta, subHz: 12000 });
      if (i % 30 === 0) assert.ok(Math.abs(s.x - dampedFree(i / 120, 1.2, zeta)) < 2e-3, `ζ ${zeta} at ${i / 120} s`);
    }
  }
  for (let t = 0; t < 5; t += 0.01) assert.ok(dampedFree(t, 1, 1) >= 0 && dampedFree(t, 1, 1.6) >= 0, 'no overshoot');
  const T = settleTime(0.8, 0.1, 0.05);
  near(Math.exp(-0.1 * 2 * Math.PI * 0.8 * T), 0.05, 1e-12, 'settle envelope');
  assert.equal(dampedFree(-1, 1, 0.2, 0.7), 0.7);
});

test('springStep gives the same motion at 30, 60 and 144 fps', () => {
  const run = (fps) => { const s = { x: 0, v: 0 }; for (let i = 0; i < fps * 2; i++) springStep(s, 1, 1 / fps, { hz: 1.5, zeta: 0.2 }); return s.x; };
  const a = run(30), b = run(60), c = run(144);
  assert.ok(Math.abs(a - b) < 0.02 && Math.abs(b - c) < 0.02, `${a} ${b} ${c}`);
});

test('measureOscillation: a simulated nonlinear pendulum matches 2π√(L/g) within ±2 %, and ζ is recovered', () => {
  for (const L of [0.15, 0.4, 1.2]) {
    const w2 = G / L, dt = 1 / 240, xs = [];
    let th = 10 * Math.PI / 180, om = 0;                       // 10°: nonlinear error ~0.2 %
    for (let i = 0; i < 240 * 12; i++) {
      const sub = 8, h = dt / sub;
      for (let k = 0; k < sub; k++) { om += -w2 * Math.sin(th) * h; th += om * h; }
      xs.push(th);
    }
    const m = measureOscillation(xs, dt);
    near(m.hz, pendulumHz(L), 0.02, `L ${L}`);
    assert.ok(m.zeta < 0.01, 'undamped');
  }
  const dt = 1 / 120, xs = [];
  for (let i = 0; i < 120 * 10; i++) xs.push(dampedFree(i * dt, 0.9, 0.08));
  const m = measureOscillation(xs, dt);
  near(m.hz, dampedHz(0.9, 0.08), 0.02, 'damped hz');
  near(m.zeta, 0.08, 0.05, 'ζ from log decrement');
  assert.equal(measureOscillation([0, 1, 0, -1], dt), null, 'needs two cycles');
});
