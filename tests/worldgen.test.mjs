// Tests for the overworld template of scenewright-procedural (templates/worldgen.js): determinism, a safe home island, roads
// through every crossing, softmax biome weights and dithered picks, one site per block, finds spacing, place names,
// structure stamping.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hash01, createTerrain, latticeRoadDistance, createClimate, band, softmaxBiomeWeights, pickBiomeByHash, pickPropRow,
  districtPalette, sitePerBlock, createSites, flattenToSite, findAt, placeName, titled, stampFootprint, ROOTS, ENDS,
} from '../plugin/scenewright/skills/scenewright-procedural/templates/worldgen.js';

test('terrain and climate are deterministic by seed', () => {
  const a = createTerrain(7), b = createTerrain(7), c = createTerrain(8);
  const pts = [[0, 0], [123.4, -88.1], [900, 412], [-2500, 3100]];
  for (const [x, z] of pts) assert.equal(a.height(x, z), b.height(x, z));
  assert.ok(pts.some(([x, z]) => a.height(x, z) !== c.height(x, z)));
  const k1 = createClimate(7), k2 = createClimate(7);
  assert.deepEqual(k1(640, -300, 2), k2(640, -300, 2));
});

test('home is always dry land without mountains, whatever the seed', () => {
  for (let s = 1; s <= 60; s++) {
    const t = createTerrain(s * 7919);
    assert.ok(t.height(0, 0) > 0.5, `seed ${s}: start under water (${t.height(0, 0)})`);
    for (let a = 0; a < 16; a++) for (const r of [20, 60]) {
      const h = t.height(Math.cos(a) * r, Math.sin(a) * r);
      assert.ok(h > 0, `seed ${s}: water ${r} m from home`);
    }
    for (let k = 0; k < 40; k++) {
      const x = (hash01(k, s, 1) - 0.5) * 240, z = (hash01(k, s, 2) - 0.5) * 240;
      assert.ok(t.height(x, z) < 12, `seed ${s}: mountain inside the home ring`);
    }
  }
});

test('mountains, rivers and lakes appear further out', () => {
  const t = createTerrain(20261123);
  let high = 0, low = 0;
  for (let k = 0; k < 4000; k++) {
    const x = (hash01(k, 3, 9) - 0.5) * 4000, z = (hash01(k, 4, 9) - 0.5) * 4000;
    if (Math.hypot(x, z) < 400) continue;
    const h = t.height(x, z);
    if (h > 15) high++;
    if (h < 0) low++;
  }
  assert.ok(high > 20, `too few peaks (${high})`);
  assert.ok(low > 20, `too little water (${low})`);
});

test('climate fields are exactly neutral at home and free far away', () => {
  const clim = createClimate(5);
  const c = clim(0, 0, 1);
  assert.equal(c.temp, 0.5); assert.equal(c.moist, 0.5); assert.equal(c.magic, 0.45); assert.equal(c.far, 0);
  const far = clim(3000, -2000, 1);
  assert.equal(far.far, 1);
  assert.notEqual(far.temp, 0.5);
});

test('roads pass exactly through every lattice crossing', () => {
  const L = 256;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    assert.equal(latticeRoadDistance(i * L, j * L, { L, seed: 3 }), 0);
    // straight and unwarped next to the crossing, so a site plaza lines up with the road
    for (const d of [-20, -8, 8, 20]) {
      assert.equal(latticeRoadDistance(i * L + d, j * L, { L, seed: 3 }), 0);
      assert.equal(latticeRoadDistance(i * L, j * L + d, { L, seed: 3 }), 0);
    }
  }
  let bent = 0;
  for (let k = 0; k < 200; k++) {
    const x = k * 0.9 * L / 200 + 0.05 * L;
    const z = 3 * L;
    if (latticeRoadDistance(x + 128, z, { L, seed: 3 }) > 0.5) bent++;
  }
  assert.ok(bent > 10, 'roads should wander between crossings');
});

test('softmax weights are positive and sum to 1; the best index has the top weight', () => {
  for (let k = 0; k < 500; k++) {
    const scores = Array.from({ length: 12 }, (_, i) => hash01(k, i, 77) * 2 - 0.5);
    const w = new Float32Array(scores.length);
    const best = softmaxBiomeWeights(scores, 9, w);
    const sum = w.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-5, `sum ${sum}`);
    assert.equal(best, scores.indexOf(Math.max(...scores)));
    for (const v of w) assert.ok(v > 0 && v <= w[best] + 1e-7);
  }
  // hugely different scores must not produce NaN
  const w = new Float32Array(3);
  assert.equal(softmaxBiomeWeights([1000, -1000, 0], 9, w), 0);
  assert.ok(w.every(Number.isFinite) && Math.abs(w[0] - 1) < 1e-6);
});

test('dithered biome picks by cell hash follow the weights within tolerance', () => {
  const weights = new Float32Array(4);
  softmaxBiomeWeights([0.62, 0.58, 0.5, 0.3], 9, weights);
  const counts = new Array(weights.length).fill(0), N = 40000;
  let n = 0;
  for (let x = 0; x < 200; x++) for (let z = 0; z < 200; z++) { counts[pickBiomeByHash(weights, hash01(x, z, 21))]++; n++; }
  assert.equal(n, N);
  weights.forEach((w, i) => assert.ok(Math.abs(counts[i] / N - w) < 0.01, `biome ${i}: ${counts[i] / N} vs ${w}`));
});

test('band, prop rows and district palettes behave', () => {
  assert.ok(band(0.5, 0.3, 0.7) > 0.99);
  assert.equal(band(0.0, 0.3, 0.7), 0);
  const table = [['tree', 0.02, 0.5], ['rock', 0.01, 0.02]];
  let sparse = 0, dense = 0;
  for (let k = 0; k < 20000; k++) {
    if (pickPropRow(table, 0, hash01(k, 0, 5))?.[0] === 'tree') sparse++;
    if (pickPropRow(table, 1, hash01(k, 0, 5))?.[0] === 'tree') dense++;
  }
  assert.ok(Math.abs(sparse / 20000 - 0.02) < 0.006 && Math.abs(dense / 20000 - 0.5) < 0.02);
  assert.equal(districtPalette([10, 20, 30], 0.0, 0.9, 0.9), 10);
  assert.equal(districtPalette([10, 20, 30], 0.0, 0.1, 0.9), 30); // a stray ignores the district
});

test('exactly one block site per block of crossings, none in the home block', () => {
  const B = 5;
  for (let I = -4; I <= 4; I++) for (let J = -4; J <= 4; J++) {
    let n = 0;
    for (let di = 0; di < B; di++) for (let dj = 0; dj < B; dj++) if (sitePerBlock(I * B - 2 + di, J * B - 2 + dj, 11, B)) n++;
    assert.equal(n, I === 0 && J === 0 ? 0 : 1, `block ${I},${J}`);
  }
});

test('sites: home kind at the origin, suits and declines respected, terrain flattened with a fade ring', () => {
  const t = createTerrain(9);
  const kinds = [
    { id: 'town', weight: 0, build: () => ({ r: 26, fade: 22, h: 3, clear: 27 }) },
    { id: 'market', weight: 0, build: (c) => (c.natural > 0.9 ? { r: 26, fade: 22, h: c.natural, clear: 27 } : null) },
    { id: 'farm', weight: 2, suits: ['meadow'], build: (c) => ({ r: 13, fade: 10, h: c.natural, clear: 14 }) },
    { id: 'shrine', weight: 3, build: (c) => (c.natural > 1.6 && c.natural < 15 ? { r: 9, fade: 10, h: c.natural, clear: 10 } : null) },
  ];
  const biomeAt = (x) => (x > 0 ? 'meadow' : 'frost');
  const sites = createSites({ seed: 9, kinds, naturalHeight: t.height, biomeAt, homeKind: 'town', blockKind: 'market' });
  assert.equal(sites.siteAt(0, 0).kind, 'town');
  assert.equal(sites.siteAt(3, 2), sites.siteAt(3, 2)); // cached
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
    const s = sites.siteAt(i, j);
    if (!s) continue;
    if (s.kind === 'farm') assert.ok(i > 0, 'farm outside the biome it suits');
    if (s.kind === 'shrine') assert.ok(s.h > 1.6 && s.h < 15, 'build() should have declined');
  }
  const s = sites.siteAt(0, 0);
  assert.equal(flattenToSite(10, s, s.x + 5, s.z), 3);
  const mid = flattenToSite(10, s, s.x + s.r + s.fade / 2, s.z);
  assert.ok(mid > 3 && mid < 10);
  assert.equal(flattenToSite(10, s, s.x + s.r + s.fade + 1, s.z), 10);
});

test('finds: deterministic, snapped to cell centres, spaced apart, absent where rejected', () => {
  const F = 96, cell = 4, all = [];
  for (let i = -10; i < 10; i++) for (let j = -10; j < 10; j++) {
    const f = findAt(i, j, 3, { F, cell });
    assert.deepEqual(f, findAt(i, j, 3, { F, cell }));
    if (!f) continue;
    assert.equal(((f.x / cell) % 1 + 1) % 1, 0.5);
    assert.ok(f.x >= i * F && f.x < (i + 1) * F);
    all.push(f);
  }
  assert.ok(all.length > 150 && all.length < 340, `presence ${all.length}/400`);
  for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++)
    assert.ok(Math.hypot(all[a].x - all[b].x, all[a].z - all[b].z) >= 0.4 * F - cell);
  assert.equal(findAt(1, 1, 3, { accept: () => false }), null);
});

test('place names never double an ending', () => {
  const seen = new Set();
  for (let i = -40; i < 40; i++) for (let j = -40; j < 40; j++) {
    const n = placeName(i, j, 20261123);
    seen.add(n);
    const root = ROOTS.find((r) => n.startsWith(r) && ENDS.includes(n.slice(r.length)));
    assert.ok(root, `${n} is not root + ending`);
    assert.notEqual(root.at(-1).toLowerCase(), n[root.length].toLowerCase(), `${n}: doubled letter at the join`);
    for (const [pattern, fallback] of [['{} Hollow', 'Caves of {}'], ['{} Well', 'Spring of {}'], ['{} Ford', 'Crossing at {}']]) {
      const t = titled(n, pattern, fallback).toLowerCase().split(/\s+/);
      const word = pattern.split(' ').at(-1).toLowerCase();
      assert.ok(!(t.at(-1) === word && t.at(-2)?.endsWith(word)), `doubled title for ${n}`);
    }
  }
  assert.ok(seen.size > 200, 'names should vary');
  assert.equal(titled('Ashhollow', '{} Hollow', 'Caves of {}'), 'Caves of Ashhollow');
  assert.equal(titled('Fenwick', '{} Hollow', 'Caves of {}'), 'Fenwick Hollow');
});

test('stamping writes a structure into every overlapped cell and reports conflicts', () => {
  const cpc = 8, cell = 4, cells = new Array(cpc * cpc).fill(null), conflicts = [];
  const house = { id: 'house', x: 16, z: 16 }, well = { id: 'well', x: 18, z: 16 };
  const n = stampFootprint(cells, cpc, cell, 0, 0, house, 5, () => conflicts.push('x'));
  assert.equal(n, 4 + 8); // 2 × 2 cells at the corner plus the ring the 5 m reach touches
  assert.equal(cells[3 * cpc + 3], house);
  stampFootprint(cells, cpc, cell, 0, 0, well, 1.5, (p, other) => conflicts.push(other.id));
  assert.deepEqual(conflicts, ['house', 'house']); // the well sits on the border of two cells the house holds
});
