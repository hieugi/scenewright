// Tests for scenewright-procedural templates/oklab.js (Oklab / OkLCh mixing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../plugin/scenewright/skills/scenewright-procedural/templates/oklab.js';

const close = (a, b, eps, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `${msg}: ${a} vs ${b}`));
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('reference values from the Oklab article: white, black, sRGB red', () => {
  close(K.linearToOklab([1, 1, 1]), [1, 0, 0], 1e-4, 'white');
  close(K.linearToOklab([0, 0, 0]), [0, 0, 0], 1e-9, 'black');
  close(K.linearToOklab([1, 0, 0]), [0.62796, 0.22486, 0.12585], 1e-4, 'red');
});

test('round trips: linear <-> Oklab <-> OkLCh, and sRGB transfer', () => {
  for (const c of [[0.2, 0.5, 0.9], [1, 0.3, 0], [0.01, 0.01, 0.02], [0.7, 0.7, 0.7]]) {
    close(K.oklabToLinear(K.linearToOklab(c)), c, 1e-6, 'lab');
    close(K.oklabToLinear(K.oklchToOklab(K.oklabToOklch(K.linearToOklab(c)))), c, 1e-6, 'lch');
    close(K.srgbToLinear(K.linearToSrgb(c)), c, 1e-9, 'srgb');
  }
});

test('the reason to use it: Oklab keeps lightness even, OkLCh also keeps saturation (measured values)', () => {
  const L = (c) => K.linearToOklab(c)[0], C = (c) => K.oklabToOklch(K.linearToOklab(c))[1];
  const pair = (a, b) => [K.srgbToLinear(a), K.srgbToLinear(b), a, b];
  // red-blue: mixing the sRGB numbers dips darker than both ends (0.44 against 0.46 and 0.59)
  let [A, B, a, b] = pair([0.9, 0.1, 0.1], [0.1, 0.2, 0.9]);
  const srgbMid = K.srgbToLinear(a.map((v, i) => (v + b[i]) / 2));
  assert.ok(L(srgbMid) < Math.min(L(A), L(B)), `sRGB-space mid ${L(srgbMid)}`);
  // navy-orange sky: a linear RGB mix runs bright (0.60 against an even 0.49)
  [A, B] = pair([0.05, 0.08, 0.3], [0.98, 0.55, 0.2]);
  const linMid = A.map((v, i) => (v + B[i]) / 2), even = (L(A) + L(B)) / 2;
  assert.ok(L(linMid) - even > 0.08, `linear mid ${L(linMid)} vs even ${even}`);
  assert.ok(Math.abs(L(K.mixOklab(A, B, 0.5)) - even) < 1e-3 && Math.abs(L(K.mixOklch(A, B, 0.5)) - even) < 1e-3);
  // blue-yellow (near-complementary): linear RGB and straight Oklab pass close to grey, OkLCh keeps colour
  [A, B] = pair([0.1, 0.2, 0.9], [0.95, 0.85, 0.1]);
  const lin2 = A.map((v, i) => (v + B[i]) / 2);
  assert.ok(C(lin2) < 0.03 && C(K.mixOklab(A, B, 0.5)) < 0.06, `greyish: ${C(lin2)}, ${C(K.mixOklab(A, B, 0.5))}`);
  assert.ok(C(K.mixOklch(A, B, 0.5)) > 4 * C(lin2), `OkLCh chroma ${C(K.mixOklch(A, B, 0.5))}`);
});

test('OkLCh takes the short way round the hue circle, and a grey end keeps the other hue', () => {
  const hueOf = (c) => K.oklabToOklch(K.linearToOklab(c))[2];
  const magenta = K.srgbToLinear([0.9, 0.1, 0.6]), orange = K.srgbToLinear([0.95, 0.5, 0.1]);
  const mid = hueOf(K.mixOklch(magenta, orange, 0.5));
  const h0 = hueOf(magenta), h1 = hueOf(orange);
  const between = (h) => { const d = (x) => Math.abs(Math.atan2(Math.sin(x - h), Math.cos(x - h))); return d(h0) + d(h1); };
  assert.ok(between(mid) < Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0))) + 1e-3, 'mid hue lies on the short arc');
  const grey = [0.2, 0.2, 0.2];
  assert.ok(Math.abs(hueOf(K.mixOklch(grey, orange, 0.5)) - h1) < 0.02, 'hue of the coloured end');
});

test('out-of-gamut results are pulled in by lowering chroma, at constant lightness', () => {
  const out = K.oklabToLinear(K.oklchToOklab([0.7, 0.4, 2.5]));
  assert.ok(out.some((x) => x < 0 || x > 1), 'test colour must start outside the gamut');
  const inn = K.clampChroma(out);
  assert.ok(inn.every((x) => x >= 0 && x <= 1));
  assert.ok(Math.abs(K.linearToOklab(inn)[0] - 0.7) < 0.01, 'lightness kept');
});

test('gradient and bakeGradient: ends exact, monotone lightness for a dark-to-light ramp', () => {
  const stops = [{ at: 0, color: K.srgbToLinear([0.05, 0.05, 0.2]) }, { at: 0.6, color: K.srgbToLinear([0.9, 0.4, 0.2]) }, { at: 1, color: [1, 1, 0.95] }];
  close(K.gradient(stops, 0), stops[0].color, 1e-9, 'start');
  close(K.gradient(stops, 1), stops[2].color, 1e-9, 'end');
  let last = -1;
  for (let i = 0; i <= 50; i++) { const y = lum(K.gradient(stops, i / 50)); assert.ok(y >= last - 1e-6, `luminance drops at ${i}`); last = y; }
  const row = K.bakeGradient(stops, 16);
  assert.equal(row.length, 64);
  assert.deepEqual([...row.slice(60, 64)], [255, 255, Math.round(K.linearToSrgb([0.95])[0] * 255), 255]); // linear 0.95 is sRGB 249
});

test('the GLSL version declares the three functions', () => {
  for (const f of ['vec3 linearToOklab(', 'vec3 oklabToLinear(', 'vec3 mixOklab(']) assert.ok(K.OKLAB_GLSL.includes(f), f);
});
