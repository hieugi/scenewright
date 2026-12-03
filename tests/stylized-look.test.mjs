// Tests for stylized lighting math (scenewright-lighting templates/stylized-look.js) and the code-only paper surface
// (scenewright-materials templates/paper.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wrapDiffuse, leakIrradiance, backLight, shadowRatios, acesFit, linearToSrgb, hexToSrgb, inverseTone,
  tiltDepthScale, tiltShiftCoC, periodicBox, pulseIntegral, subpixelFade, histogramExposure,
} from '../plugin/scenewright/skills/scenewright-lighting/templates/stylized-look.js';
import { paperFibre, sheetLines, toothRelRms, mulberry32 } from '../plugin/scenewright/skills/scenewright-materials/templates/paper.js';

test('wrap diffuse: Lambert at wrap 0, lit past the terminator with wrap', () => {
  assert.equal(wrapDiffuse(0.5, 0), 0.5);
  assert.equal(wrapDiffuse(-0.1, 0), 0);
  assert.ok(wrapDiffuse(-0.1, 0.3) > 0);
  assert.equal(wrapDiffuse(1, 0.3), 1);
});

test('shadow leak: full shadow keeps the leak colour, lit keeps the key', () => {
  const leak = [0.63, 0.38, 0.17];
  assert.deepEqual(leakIrradiance(1, [1, 1, 1], leak, 0), leak);
  assert.deepEqual(leakIrradiance(1, [2, 2, 2], leak, 1), [2, 2, 2]);
  assert.ok(backLight(-1) > 0.29 && backLight(1) === 0);
});

test('shadow ratios warn outside 0.7–0.87 (broad) and 0.6–0.7 (contact)', () => {
  assert.equal(shadowRatios({ lit: 0.6, broad: 0.48, contact: 0.39 }).warnings.length, 0);
  const r = shadowRatios({ lit: 0.6, broad: 0.25, contact: 0.5 });
  assert.equal(r.warnings.length, 2);
});

test('inverse tone lands on the design hex after exposure + ACES + sRGB', () => {
  const pipeline = (lin) => lin.map((c) => linearToSrgb(acesFit(c * 0.82)));
  for (const hex of ['#f3e6cf', '#2b3a55', '#a0602c']) {
    const target = hexToSrgb(hex);
    const { linear, error } = inverseTone(target, pipeline);
    assert.ok(error < 1 / 255, `${hex} error ${error}`);
    assert.ok(linear.every((v) => v > 0));
  }
});

test('tilt-shift CoC: sharp in the band, grows away, near side blurs sooner', () => {
  const k = tiltDepthScale((28 * Math.PI) / 180, (48 * Math.PI) / 180);
  assert.ok(k > 1);
  const at = (y, depth) => tiltShiftCoC({ y, depth, focusY: 0.45, focusDepth: 10, kDepth: k });
  assert.equal(at(0.45, 10), 0);
  assert.ok(at(0.95, 30) > 10);
  const far = tiltShiftCoC({ y: 0.7, depth: 10, mixDepth: 0 }), near = tiltShiftCoC({ y: 0.2, depth: 10, mixDepth: 0 });
  assert.ok(near > far);
  assert.equal(tiltShiftCoC({ y: 1, depth: 10, mixDepth: 0, height: 540 }) * 2, tiltShiftCoC({ y: 1, depth: 10, mixDepth: 0 }));
});

test('periodic box filter: exact when sharp, converges to duty when the pixel spans many periods', () => {
  assert.ok(Math.abs(pulseIntegral(2.3, 0.5) - 1.3) < 1e-12);
  assert.equal(periodicBox(0.25, 0, 0.5), 1);
  assert.equal(periodicBox(0.75, 0, 0.5), 0);
  for (const x of [0.1, 3.37, 17.9]) assert.ok(Math.abs(periodicBox(x, 40, 0.3) - 0.3) < 0.02);
  // no sample is outside [0, 1]
  for (let x = 0; x < 3; x += 0.07) { const v = periodicBox(x, 0.6, 0.4); assert.ok(v >= 0 && v <= 1 + 1e-9); }
  assert.equal(subpixelFade(2), 1);
  assert.equal(subpixelFade(0.5), 0);
});

test('histogram exposure: partial compensation keeps bright scenes brighter than dark ones', () => {
  const dark = new Array(500).fill(0.02), bright = new Array(500).fill(1.5);
  const d = histogramExposure(dark), b = histogramExposure(bright);
  assert.ok(d.exposure > 1 && b.exposure < 1);
  assert.ok(0.02 * d.exposure < 1.5 * b.exposure);
  const full = histogramExposure(dark, { strength: 1, bins: 256 });
  assert.ok(Math.abs(0.02 * full.exposure - 0.18) / 0.18 < 0.15);
});

test('paper fibre: deterministic, packed around 0.5, tileable, tooth in range', () => {
  const a = paperFibre(128, { seed: 3 }), b = paperFibre(128, { seed: 3 });
  assert.deepEqual(a.rgba.slice(0, 64), b.rgba.slice(0, 64));
  const N = a.N, h = a.height;
  let mb = 0; for (let i = 0; i < N * N; i++) mb += a.rgba[i * 4 + 2];
  assert.ok(Math.abs(mb / (N * N) - 127.5) < 3);
  // seam: the step across the wrap edge is no bigger than steps inside the tile
  let seam = 0, inner = 0;
  for (let y = 0; y < N; y++) { seam += Math.abs(h[y * N] - h[y * N + N - 1]); inner += Math.abs(h[y * N + N / 2] - h[y * N + N / 2 - 1]); }
  assert.ok(seam / inner < 1.5, `seam ratio ${seam / inner}`);
  const r = toothRelRms(a.rgba);
  assert.ok(r > 0.25 && r < 0.4, `tooth relRms ${r}`); // ≈ 2 × toothGain before the shader's toothAmt
});

test('sheet lines: bands near white with darker gaps', () => {
  const s = sheetLines(64, 40);
  const min = Math.min(...s), max = Math.max(...s);
  assert.ok(min < 0.75 && max > 0.9 && max <= 1);
  assert.ok(typeof mulberry32(1)() === 'number');
});
