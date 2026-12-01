// Tests for plugin/scenewright/skills/scenewright-procedural/templates/procgen-core.js — run: node --test "tests/*.test.mjs"
// Checks: reproducible RNG, noise in range, finite and stable DSP, seamless loops, valid WAV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../plugin/scenewright/skills/scenewright-procedural/templates/procgen-core.js';

const SR = 44100;
const finite = (x) => x.every(Number.isFinite);
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('stream with same name + seed gives the same sequence, a different name a different one', () => {
  const a = P.stream('kelp', 7), b = P.stream('kelp', 7), c = P.stream('rock', 7);
  const sa = [a(), a(), a()];
  assert.deepEqual(sa, [b(), b(), b()]);
  assert.notEqual(c(), sa[0]);
});

test('mulberry32 lies in [0,1) and is uniform', () => {
  const r = P.mulberry32(1); let mn = 1, mx = 0, sum = 0;
  for (let i = 0; i < 2e5; i++) { const v = r(); mn = Math.min(mn, v); mx = Math.max(mx, v); sum += v; }
  assert.ok(mn >= 0 && mx < 1);
  assert.ok(Math.abs(sum / 2e5 - 0.5) < 0.005);
});

test('fbm3, ridged3 in [0,1]; worley sane; vnoise3 continuous', () => {
  let nmin = 1, nmax = 0, rmin = 1, rmax = 0;
  for (let i = 0; i < 5000; i++) {
    const x = i * 0.173, y = i * 0.071, z = i * 0.031;
    const n = P.fbm3(x, y, z, 5); nmin = Math.min(nmin, n); nmax = Math.max(nmax, n);
    const q = P.ridged3(x, y, z); rmin = Math.min(rmin, q); rmax = Math.max(rmax, q);
    const [f1, f2] = P.worley2(x, y); assert.ok(f1 >= 0 && f2 >= f1 && f2 < 2);
  }
  assert.ok(nmin >= 0 && nmax <= 1 && nmax - nmin > 0.4);
  assert.ok(rmin >= 0 && rmax <= 1);
  assert.ok(Math.abs(P.vnoise3(1.5, 2.5, 3.5) - P.vnoise3(1.5001, 2.5, 3.5)) < 1e-3);
});

test('sound recipes: finite, right length and peak', () => {
  const rnd = P.stream('audio', 1);
  const click = P.recipeMetalClick(SR, rnd);
  assert.ok(finite(click)); assert.equal(click.length, Math.round(0.13 * SR)); assert.ok(Math.abs(peak(click) - 0.5) < 1e-6);
  const wind = P.recipeWindLoop(2, SR, rnd);
  assert.ok(finite(wind)); assert.equal(wind.length, 2 * SR);
  const bub = P.recipeBubble(SR, rnd); assert.ok(finite(bub) && peak(bub) > 0.39);
});

test('loop is seamless after crossfade', () => {
  const w = P.recipeWindLoop(2, SR, P.stream('loop', 3));
  let s = 0; for (let i = 1; i < w.length; i++) s += Math.abs(w[i] - w[i - 1]);
  assert.ok(Math.abs(w[0] - w[w.length - 1]) < (s / w.length) * 10);
});

test('biquad stable (frequency clamp, sweep) and lowpass cuts highs', () => {
  const rnd = P.stream('bq', 2);
  assert.ok(finite(P.biquad(P.whiteNoise(0.5, SR, rnd), 'lp', 30000, 0.7, SR)));
  assert.ok(finite(P.biquad(P.whiteNoise(0.5, SR, rnd), 'hp', 5, 10, SR)));
  const sw = P.biquad(P.whiteNoise(0.5, SR, rnd), 'bp', (p) => 100 + p * 15000, 2, SR);
  assert.ok(finite(sw) && peak(sw) < 50);
  const hf = (x) => { let s = 0; for (let i = 1; i < x.length; i++) s += (x[i] - x[i - 1]) ** 2; return s; };
  const w0 = P.whiteNoise(0.5, SR, P.mulberry32(5));
  assert.ok(hf(P.biquad(w0.slice(), 'lp', 500, 0.7, SR)) < hf(w0) * 0.01);
});

test('impulse response decays to 0; WAV header valid', () => {
  const ir = P.impulseResponse(1, SR, P.stream('ir', 1));
  assert.ok(finite(ir) && Math.abs(ir[ir.length - 1]) < 1e-3);
  const x = P.recipeBubble(SR, P.stream('wav', 1)), wav = P.toWav([x, x], SR), v = new DataView(wav);
  const tag = (o) => String.fromCharCode(...new Uint8Array(wav, o, 4));
  assert.equal(tag(0), 'RIFF'); assert.equal(tag(8), 'WAVE'); assert.equal(tag(36), 'data');
  assert.equal(v.getUint16(22, true), 2); assert.equal(v.getUint32(24, true), SR);
  assert.equal(wav.byteLength, 44 + x.length * 4);
});
