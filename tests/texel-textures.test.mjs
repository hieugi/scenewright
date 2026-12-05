// Tests for plugin/scenewright/skills/scenewright-materials/templates/texel-textures.js — run: node --test "tests/*.test.mjs"
// Checks: same seed gives the same bytes, another seed differs; layer count and names; values in range; noise repeats on
// its period; every layer tiles (the jump across the wrap seam is no larger than ordinary neighbour jumps inside).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../plugin/scenewright/skills/scenewright-materials/templates/texel-textures.js';

const N = T.TEXEL_SIZE;

test('same seed gives identical bytes, another seed differs', () => {
  const a = T.makeTexelLayers({ seed: 3 }), b = T.makeTexelLayers({ seed: 3 }), c = T.makeTexelLayers({ seed: 4 });
  assert.deepEqual(a.data, b.data);
  let diff = 0; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== c.data[i]) diff++;
  assert.ok(diff > a.data.length * 0.1, `only ${diff} bytes differ between seeds`);
});

test('layer list, size and buffer length', () => {
  const o = T.makeTexelLayers();
  assert.equal(o.size, 64);
  assert.deepEqual(o.layers, ['dirt', 'rock', 'masonry', 'wood', 'cobble', 'metal', 'slate', 'cloth', 'plain', 'bone', 'thatch']);
  assert.equal(o.data.length, N * N * 4 * o.layers.length);
});

test('hash and periodic noise stay in [0,1) and repeat on their period', () => {
  for (let i = 0; i < 2000; i++) {
    const v = T.h2(i, i * 7 + 3, 5); assert.ok(v >= 0 && v < 1);
    const x = (i % 97) * 0.37, y = (i % 89) * 0.29;
    const n = T.pnoise2(x, y, 8, 4, 1); assert.ok(n >= 0 && n <= 1);
    assert.ok(Math.abs(n - T.pnoise2(x + 8, y + 4, 8, 4, 1)) < 1e-9);
    assert.ok(Math.abs(T.pfbm(x, y, 4, 2, 3) - T.pfbm(x + 4, y + 4, 4, 2, 3)) < 1e-9);
  }
});

test('albedo is not blown out or black, height uses its range', () => {
  const o = T.makeTexelLayers();
  o.layers.forEach((name, L) => {
    let sum = 0, hMin = 255, hMax = 0;
    for (let i = 0; i < N * N; i++) {
      const p = (L * N * N + i) * 4;
      sum += (o.data[p] + o.data[p + 1] + o.data[p + 2]) / 3;
      hMin = Math.min(hMin, o.data[p + 3]); hMax = Math.max(hMax, o.data[p + 3]);
    }
    const mean = sum / (N * N);
    assert.ok(mean > 60 && mean < 200, `${name}: mean albedo byte ${mean.toFixed(1)}`);
    assert.ok(hMax - hMin >= 16, `${name}: height range ${hMin}..${hMax}`);
  });
});

test('every layer tiles: the wrap seam looks like an inside line at the same phase', () => {
  // Bricks, planks and slates have joints every 8 or 16 texels, so the seam (63 → 0) is compared with the line
  // 31 → 32, which sits at the same phase of every pattern, not with the average neighbour jump.
  const o = T.makeTexelLayers({ seed: 1 });
  const lum = (L, x, y) => { const p = ((L * N + y) * N + x) * 4; return o.data[p] + o.data[p + 1] + o.data[p + 2] + o.data[p + 3]; };
  o.layers.forEach((name, L) => {
    let midX = 0, midY = 0, seamX = 0, seamY = 0;
    for (let a = 0; a < N; a++) {
      midX += Math.abs(lum(L, 32, a) - lum(L, 31, a)); midY += Math.abs(lum(L, a, 32) - lum(L, a, 31));
      seamX += Math.abs(lum(L, 0, a) - lum(L, N - 1, a)); seamY += Math.abs(lum(L, a, 0) - lum(L, a, N - 1));
    }
    [midX, midY, seamX, seamY] = [midX, midY, seamX, seamY].map((v) => v / N);
    assert.ok(seamX <= midX * 2 + 20, `${name}: x seam ${seamX.toFixed(1)} vs inside line ${midX.toFixed(1)}`);
    assert.ok(seamY <= midY * 2 + 20, `${name}: y seam ${seamY.toFixed(1)} vs inside line ${midY.toFixed(1)}`);
  });
});
