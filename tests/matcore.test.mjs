// Tests for plugin/scenewright/skills/scenewright-materials/templates/matcore.js — run: node --test "tests/*.test.mjs"
// Checks: hash and noise are reproducible and in range; noise and Voronoi tile seamlessly (left edge matches right edge);
// damage masks cluster (mostly clean at low amt); Sobel on a flat plane gives (0,0,1); bakeSurface packs correctly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../plugin/scenewright/skills/scenewright-materials/templates/matcore.js';

test('hash2 reproducible, in [0,1), different seeds give different values', () => {
  assert.equal(M.hash2(3, 7, 1), M.hash2(3, 7, 1));
  assert.notEqual(M.hash2(3, 7, 1), M.hash2(3, 7, 2));
  let mn = 1, mx = 0, sum = 0;
  for (let i = 0; i < 20000; i++) { const v = M.hash2(i, i * 3 + 1, 5); mn = Math.min(mn, v); mx = Math.max(mx, v); sum += v; }
  assert.ok(mn >= 0 && mx < 1);
  assert.ok(Math.abs(sum / 20000 - 0.5) < 0.01);
});

test('gnoise and fbm lie in [0,1] and have amplitude', () => {
  let mn = 1, mx = 0;
  for (let i = 0; i < 4000; i++) {
    const u = (i * 0.6180339) % 1, v = (i * 0.4142135) % 1;
    const f = M.fbm(u, v, { per: 4, octaves: 5, seed: 2 });
    mn = Math.min(mn, f); mx = Math.max(mx, f);
  }
  assert.ok(mn >= 0 && mx <= 1);
  assert.ok(mx - mn > 0.4, `fbm amplitude too small: ${mx - mn}`);
});

test('noise tiles: values at u and u+1 are equal (v axis too)', () => {
  for (let k = 0; k < 50; k++) {
    const u = k / 50, v = (k * 7 % 50) / 50;
    assert.ok(Math.abs(M.gnoise(u * 4, v * 4, 4, 4, 3) - M.gnoise((u + 1) * 4, v * 4, 4, 4, 3)) < 1e-9);
    assert.ok(Math.abs(M.fbm(u, v, { per: 3, seed: 9 }) - M.fbm(u + 1, v, { per: 3, seed: 9 })) < 1e-9);
    assert.ok(Math.abs(M.fbm(u, v, { per: [8, 2], seed: 9 }) - M.fbm(u, v + 1, { per: [8, 2], seed: 9 })) < 1e-9);
    const a = M.voronoi(u, v, { per: 6, seed: 4 }), b = M.voronoi(u + 1, v, { per: 6, seed: 4 });
    assert.ok(Math.abs(a.f1 - b.f1) < 1e-9 && a.id === b.id);
  }
});

test('noise is continuous across cell seams', () => {
  const e = 1e-4;
  for (let k = 0; k < 20; k++) {
    const v = k / 20;
    const left = M.fbm(e, v, { per: 4, seed: 1 }), right = M.fbm(1 - e, v, { per: 4, seed: 1 });
    assert.ok(Math.abs(left - right) < 0.02, `jump at edge: ${left} vs ${right}`);
  }
});

test('Voronoi: f2 ≥ f1 ≥ 0, id trong [0,1)', () => {
  for (let i = 0; i < 2000; i++) {
    const r = M.voronoi((i * 0.37) % 1, (i * 0.71) % 1, { per: [12, 7], seed: 1 });
    assert.ok(r.f1 >= 0 && r.f2 >= r.f1 && r.id >= 0 && r.id < 1);
  }
});

test('damage mask: low amt leaves most of the surface clean, high amt damages more', () => {
  const frac = (amt) => {
    let chip = 0, n = 0;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const m = M.damageMasks((x + 0.5) / 48, (y + 0.5) / 48, { amt, seed: 3 });
      for (const k of ['zone', 'chip', 'stain', 'run']) assert.ok(m[k] >= 0 && m[k] <= 1, `${k} outside [0,1]`);
      chip += m.chip > 0.5 ? 1 : 0; n++;
    }
    return chip / n;
  };
  const low = frac(0.15), high = frac(0.85);
  assert.ok(low < 0.25, `amt 0.15 but ${(low * 100).toFixed(0)} % chipped`);
  assert.ok(high > low, 'high amt must damage more');
});

test('blur keeps the mean and wraps edges; cavity/convexity in [0,1]', () => {
  const w = 32, h = 32;
  const f = M.field(w, h, (u, v) => M.fbm(u, v, { per: 4, seed: 5 }));
  const b = M.blur(f, w, h, 2);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(Math.abs(mean(f) - mean(b)) < 1e-4);
  for (const x of M.cavity(f, w, h)) assert.ok(x >= 0 && x <= 1);
  for (const x of M.convexity(f, w, h)) assert.ok(x >= 0 && x <= 1);
});

test('Sobel: flat plane gives (0,0,1); slope up in x gives negative nx; normals have length 1', () => {
  const w = 16, h = 16;
  const flat = new Float32Array(w * h).fill(0.5);
  const n = M.sobelNormal(flat, w, h, 3);
  assert.deepEqual([n[0], n[1], n[2]], [0, 0, 1]);
  const ramp = M.field(w, h, (u) => Math.sin(u * Math.PI * 2) * 0.1);
  const r = M.sobelNormal(ramp, w, h, 5);
  const i = (8 * w + 1) * 3; // near u ≈ 0.09: sin is rising
  assert.ok(r[i] < 0, 'nx must be negative when height rises in x');
  for (let k = 0; k < w * h; k++) assert.ok(Math.abs(Math.hypot(r[k * 3], r[k * 3 + 1], r[k * 3 + 2]) - 1) < 1e-6);
});

test('bakeSurface: right size, sRGB albedo, roughness ≥ 0.03, flat normal ≈ (128,128,255)', () => {
  const out = M.bakeSurface(() => ({ albedo: [M.srgbToLinear(0.5), M.srgbToLinear(0.5), M.srgbToLinear(0.5)], height: 0.5, rough: 0, metal: 1 }), 8, { aoFromHeight: 0 });
  assert.equal(out.albedo.length, 8 * 8 * 4);
  assert.equal(out.albedo[0], 128); // 0.214 linear ≈ 0.5 sRGB
  assert.equal(out.orm[1], Math.round(0.03 * 255));
  assert.equal(out.orm[2], 255);
  assert.deepEqual([out.normal[0], out.normal[1], out.normal[2]], [128, 128, 255]);
});

test('srgb ↔ linear round trip', () => {
  for (const c of [0, 0.01, 0.2, 0.5, 0.9, 1]) assert.ok(Math.abs(M.linearToSrgb(M.srgbToLinear(c)) - c) < 1e-9);
  assert.ok(Math.abs(M.textureMB(1024, 3) - 16) < 0.01);
});
