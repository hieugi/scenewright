// Tests for plugin/scenewright/skills/scenewright-materials/templates/physical-values.js — run: node --test "tests/*.test.mjs"
// Checks: sRGB ↔ linear, F0 ↔ IOR, the MATERIALS table has all fields and agrees with checkPBR, checkPBR catches errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../plugin/scenewright/skills/scenewright-materials/templates/physical-values.js';

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const GROUPS = new Set(['metal', 'dielectric', 'organic', 'food', 'liquid', 'glass', 'fabric']);
const isRGB = (c) => Array.isArray(c) && c.length === 3 && c.every((x) => Number.isFinite(x) && x >= 0 && x <= 1);

test('sRGB ↔ linear: reference points and round trip', () => {
  near(V.srgbToLinear(0.5), 0.214);
  near(V.srgbToLinear(0), 0, 1e-12);
  near(V.srgbToLinear(1), 1, 1e-12);
  near(V.linearToSrgb(0.18), 0.4614);
  near(V.srgbToLinear(0.04045), 0.04045 / 12.92, 1e-9); // junction of the two segments
  for (let i = 0; i <= 100; i++) {
    const c = i / 100;
    near(V.linearToSrgb(V.srgbToLinear(c)), c, 1e-9);
    near(V.srgbToLinear(V.linearToSrgb(c)), c, 1e-9);
  }
});

test('luminance with Rec.709 weights', () => {
  near(V.luminance([1, 1, 1]), 1, 1e-9);
  near(V.luminance([1, 0, 0]), 0.2126, 1e-9);
  near(V.luminance([0, 1, 0]), 0.7152, 1e-9);
});

test('F0 ↔ IOR', () => {
  near(V.f0FromIor(1.5), 0.04);
  near(V.f0FromIor(1.333), 0.0204);
  near(V.f0FromIor(1), 0, 1e-12);
  for (const n of [1.31, 1.4, 1.5, 1.76, 2.42]) near(V.iorFromF0(V.f0FromIor(n)), n, 1e-9);
});

test('calibration grey scale', () => {
  assert.equal(V.GREY_18, 0.18);
  assert.ok(V.GREY_RAMP.includes(0.18));
  for (let i = 1; i < V.GREY_RAMP.length; i++) assert.ok(V.GREY_RAMP[i] > V.GREY_RAMP[i - 1]);
  assert.ok(V.GREY_RAMP[0] >= 0.02 && V.GREY_RAMP.at(-1) <= 0.9);
});

test('every MATERIALS entry has all fields with the right types', () => {
  const ids = Object.keys(V.MATERIALS);
  assert.ok(ids.length >= 45, `only ${ids.length} entries`);
  for (const [id, m] of Object.entries(V.MATERIALS)) {
    const at = (msg) => `${id}: ${msg}`;
    assert.equal(typeof m.name, 'string', at('name'));
    assert.ok(GROUPS.has(m.group), at(`group ${m.group}`));
    assert.ok(isRGB(m.albedo), at('albedo must be [r,g,b] in [0,1]'));
    assert.ok(Array.isArray(m.roughness) && m.roughness.length === 2, at('roughness [min,max]'));
    const [r0, r1] = m.roughness;
    assert.ok(r0 >= 0 && r1 <= 1 && r0 <= r1, at(`roughness ${m.roughness}`));
    assert.ok(m.metalness === 0 || m.metalness === 1, at('metalness must be 0 or 1'));
    assert.equal(typeof m.notes, 'string', at('notes'));
    assert.ok(typeof m.source === 'string' && m.source.length > 0, at('source'));
    if (m.ior !== undefined) assert.ok(m.ior >= 1 && m.ior < 3, at('ior'));
    if (m.transmission !== undefined) assert.ok(m.transmission >= 0 && m.transmission <= 1, at('transmission'));
    if (m.attenuation) {
      assert.ok(isRGB(m.attenuation.color), at('attenuation.color'));
      assert.ok(m.attenuation.distance > 0, at('attenuation.distance'));
    }
    if (m.subsurface) {
      assert.ok(isRGB(m.subsurface.color), at('subsurface.color'));
      assert.ok(m.subsurface.radius > 0, at('subsurface.radius'));
      if (m.subsurface.radiusRGB) assert.ok(m.subsurface.radiusRGB.every((x) => x > 0), at('radiusRGB'));
    }
    if (m.sheen) assert.ok(isRGB(m.sheen.color) && m.sheen.roughness >= 0 && m.sheen.roughness <= 1, at('sheen'));
    if (m.clearcoat) assert.ok(m.clearcoat.amount >= 0 && m.clearcoat.amount <= 1 && m.clearcoat.roughness >= 0, at('clearcoat'));
    if (m.anisotropy !== undefined) assert.ok(m.anisotropy >= 0 && m.anisotropy <= 1, at('anisotropy'));
    if (/estimate/.test(m.source)) assert.ok(m.notes.length > 0, at('estimates must have notes'));
  }
});

test('all required materials are present', () => {
  const need = ['charcoal', 'asphaltFresh', 'asphaltWorn', 'concrete', 'brickRed', 'mortar', 'moss', 'sand', 'soilWet', 'soilDry',
    'marble', 'snow', 'ice', 'waterClear', 'oliveOil', 'redWine', 'milk', 'honey', 'glassSodaLime', 'porcelainGlaze', 'terracotta',
    'oak', 'beech', 'linen', 'cotton', 'woolFelt', 'leather', 'greenLeaf', 'skinLight', 'skinDark', 'tomatoSkin', 'tomatoFlesh',
    'mozzarella', 'breadCrust', 'pizzaDough', 'pepperoni', 'basil', 'rubber', 'plasticGlossy', 'plasticMatte', 'carPaintBase',
    'ironRaw', 'steelBrushed', 'rust', 'aluminium', 'copper', 'gold', 'silver', 'chrome', 'brass', 'paintedSteel'];
  for (const id of need) assert.ok(V.MATERIALS[id], `missing ${id}`);
});

test('metals: metalness 1, F0 luminance ≥ 0.45; rust and paint are dielectric', () => {
  for (const [id, m] of Object.entries(V.MATERIALS)) {
    if (m.group !== 'metal') { assert.equal(m.metalness, 0, `${id} is not a metal`); continue; }
    assert.equal(m.metalness, 1, id);
    assert.ok(V.luminance(m.albedo) >= 0.45, `${id}: ${V.luminance(m.albedo)}`);
  }
  assert.equal(V.MATERIALS.rust.metalness, 0);
  assert.equal(V.MATERIALS.paintedSteel.metalness, 0);
});

test('table is self-consistent: every entry passes checkPBR without warnings', () => {
  for (const [id, m] of Object.entries(V.MATERIALS)) {
    assert.deepEqual(V.checkPBR(m), [], `${id}: ${V.checkPBR(m).join(' | ')}`);
  }
});

test('checkPBR catches bad examples', () => {
  const plastic = V.checkPBR({ albedo: [1, 1, 1], metalness: 0.5, roughness: 0.4, group: 'dielectric' });
  assert.ok(plastic.some((s) => s.includes('half metal')), plastic.join(' | '));
  const white = V.checkPBR({ albedo: [1, 1, 1], metalness: 0, roughness: 0.4 });
  assert.ok(white.some((s) => s.includes('brighter than fresh snow')), white.join(' | '));
  const darkMetal = V.checkPBR({ albedo: [0.2, 0.1, 0.05], metalness: 1, roughness: 0.3, group: 'metal' });
  assert.ok(darkMetal.some((s) => s.includes('metal')), darkMetal.join(' | '));
  const black = V.checkPBR({ albedo: [0.005, 0.005, 0.005], metalness: 0, roughness: 0.5 });
  assert.ok(black.some((s) => s.includes('darker than charcoal')));
  const mirror = V.checkPBR({ albedo: [0.3, 0.3, 0.3], metalness: 0, roughness: [0, 0.2], group: 'dielectric' });
  assert.ok(mirror.some((s) => s.includes('micro-roughness')));
  // glass and liquids may have roughness ~0 and albedo 1
  assert.deepEqual(V.checkPBR({ albedo: [1, 1, 1], metalness: 0, roughness: 0, group: 'glass', transmission: 1 }), []);
  // broken data does not make the function throw
  assert.ok(V.checkPBR({ albedo: [NaN, 0, 0], roughness: 0.5 }).length > 0);
});
