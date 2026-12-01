// Tests for plugin/scenewright/skills/scenewright-lighting/templates/light-units.js (pure maths, no Three.js needed)
// Run: node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../plugin/scenewright/skills/scenewright-lighting/templates/light-units.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

test('sRGB ↔ linear both ways', () => {
  for (const c of [0, 0.02, 0.18, 0.5, 0.9, 1]) near(U.linearToSrgb(U.srgbToLinear(c)), c, 1e-9);
  near(U.srgbToLinear(0.5), 0.214041, 1e-5);
  near(U.linearToSrgb(3), 1, 1e-12); // clamped
});

test('colour temperature: 6500 K near white, 2700 K warm, 10 000 K cool', () => {
  const d65 = U.kelvinToRGB(6500);
  assert.ok(Math.min(...d65) > 0.9, `6500 K must be near white: ${d65}`);
  const warm = U.kelvinToRGB(2700);
  near(warm[0], 1);
  assert.ok(warm[2] < 0.3 && warm[1] < warm[0], `2700 K must lean orange: ${warm}`);
  const cold = U.kelvinToRGB(10000);
  assert.ok(cold[2] === 1 && cold[0] < 0.8, `10 000 K must lean blue: ${cold}`);
  near(U.luminance(U.kelvinToRGB(2700, { normalize: 'luminance' })), 1, 1e-9);
  // blue rises steadily with temperature (monotonic)
  let prev = -1;
  for (let k = 1500; k <= 6500; k += 500) {
    const b = U.kelvinToRGB(k)[2];
    assert.ok(b >= prev, `blue channel must rise with K (${k})`);
    prev = b;
  }
});

test('lux ↔ EV100 ↔ exposure', () => {
  near(U.ev100FromLux(100000), Math.log2(40000));
  near(U.luxFromEV100(U.ev100FromLux(321)), 321, 1e-9);
  assert.ok(U.ev100FromLux(100000) > 15 && U.ev100FromLux(100000) < 15.5, 'noon sun ≈ EV 15.3');
  assert.ok(U.ev100FromLux(300) > 6.5 && U.ev100FromLux(300) < 7.5, 'trong nhà 300 lux ≈ EV 7');
  near(U.exposureFromEV100(0), 1 / 1.2);
  near(U.exposureFromEV100(1) * 2, U.exposureFromEV100(0)); // +1 EV = half the exposure
  // 18 % grey in sunlight, exposed at the sun's EV → pre-tonemap value around 0.1–0.2
  const ev = U.ev100FromLux(100000);
  const v = U.preExpose(U.diffuseLuminance(100000, 0.18), ev);
  assert.ok(v > 0.08 && v < 0.25, `mid grey after exposure: ${v}`);
  near(U.ev100FromLuminance(12.5), Math.log2(100));
});

test('candela, lumen, lux', () => {
  near(U.candelaFromLumens(4 * Math.PI * 100), 100); // isotropic
  near(U.candelaFromLumens(1000, Math.PI / 2), 1000 / (2 * Math.PI)); // hemisphere
  assert.ok(U.candelaFromLumens(1000, Math.PI / 8) > U.candelaFromLumens(1000, Math.PI / 4), 'narrower cone gives higher cd');
  near(U.luxFromCandela(100, 2), 25);
  near(U.exposureFromAverage(0.36), 0.5);
  assert.equal(U.exposureFromAverage(0), 1);
  near(U.stops(4, 1), 2);
  near(U.stops(1, 4), -2);
  near(U.luminanceFromCandela(500, 0.5), 1000);
  near(U.halton(1, 2), 0.5); near(U.halton(2, 2), 0.25); near(U.halton(3, 2), 0.75); near(U.halton(1, 3), 1 / 3);
});

test('sun: direction, air mass, illuminance and colour by elevation', () => {
  const up = U.sunDirection(90, 0);
  near(up[1], 1);
  const east = U.sunDirection(0, 90);
  near(east[0], 1);
  near(Math.hypot(...U.sunDirection(23, 211)), 1);
  near(U.airMass(90), 1, 2e-3);
  assert.ok(U.airMass(5) > 9 && U.airMass(5) < 11.5);
  const noon = U.sunLight(70), gold = U.sunLight(8), set = U.sunLight(-3);
  assert.ok(noon.lux > 90000 && noon.lux < 115000, `noon: ${noon.lux}`);
  assert.ok(gold.lux > 10000 && gold.lux < 50000, `golden hour: ${gold.lux}`);
  assert.equal(set.lux, 0);
  assert.ok(noon.kelvin > 5400 && gold.kelvin < 3500);
  assert.ok(U.skyLux(60) > 15000 && U.skyLux(60) < 20000);
  assert.ok(U.skyLux(-6) > 2 && U.skyLux(-6) < 4, 'end of civil twilight ~3 lux');
  assert.ok(U.skyLux(-4) > U.skyLux(-6) && U.skyLux(-4) < U.skyLux(-3), 'log interpolation is monotonic');
});

test('penumbra and texel size', () => {
  near(U.penumbraWidth(1, 1.5, 1.6), 1 / 15);
  near(U.penumbraWidth(0.01, 1, 1), 0); // object touching the receiver: sharp shadow at the base
  near(U.shadowTexelSize(4, 2048), 4 / 2048);
});

test('fitDirectionalShadow fits the bounding box', () => {
  const box = { min: [-0.5, 0, -0.3], max: [0.5, 0.4, 0.3] };
  const toLight = U.sunDirection(50, 30);
  const f = U.fitDirectionalShadow(toLight, box, { margin: 0 });
  near(f.target[0], 0); near(f.target[1], 0.2); near(f.target[2], 0);
  // every box corner inside the frustum (and at least one touches the edge)
  const L = toLight.map((v) => v / Math.hypot(...toLight));
  const fwd = L.map((v) => -v);
  const right = (() => { const c = [fwd[1] * 0 - fwd[2] * 1, fwd[2] * 0 - fwd[0] * 0, fwd[0] * 1 - fwd[1] * 0]; const l = Math.hypot(...c); return c.map((v) => v / l); })();
  let maxR = 0;
  for (let i = 0; i < 8; i++) {
    const p = [i & 1 ? 0.5 : -0.5, i & 2 ? 0.4 : 0, i & 4 ? 0.3 : -0.3];
    const v = p.map((x, k) => x - f.position[k]);
    const z = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2];
    assert.ok(z >= f.near - 1e-9 && z <= f.far + 1e-9, 'trong near/far');
    maxR = Math.max(maxR, Math.abs(v[0] * right[0] + v[1] * right[1] + v[2] * right[2]));
  }
  near(maxR, f.right, 1e-9);
  assert.ok(f.extent < 2.0, `frustum must not bloat: ${f.extent}`);
  // a vertical light does not break the axes
  const top = U.fitDirectionalShadow([0, 1, 0], box);
  assert.ok(Number.isFinite(top.right) && Number.isFinite(top.top));
  near(top.right, 0.52, 1e-9); // half x side + default margin
  // far is extended so receivers behind the object stay inside; nearExtra pulls near towards the light
  const r = Math.hypot(0.5, 0.2, 0.3);
  const f0 = U.fitDirectionalShadow([0, 1, 0], box, { margin: 0, farExtra: 0 });
  near(f.far - U.fitDirectionalShadow(toLight, box, { margin: 0, farExtra: 0 }).far, 2 * r, 1e-9);
  near(f0.far - f0.near, 0.4, 1e-9); // vertical light: exactly the box height
  const fn = U.fitDirectionalShadow([0, 1, 0], box, { margin: 0, farExtra: 0, nearExtra: 5 });
  near(fn.far - fn.near, 5.4, 1e-9);
});

test('regionStats measures the right region and counts clipped pixels', () => {
  const w = 4, h = 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const v = x < 2 ? 255 : 0; // left half white, right half black
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  const all = U.regionStats(data, w, h);
  near(all.mean, 0.5); near(all.clipHi, 0.5); near(all.clipLo, 0.5);
  const left = U.regionStats(data, w, h, { x: 0, y: 0, w: 0.5, h: 1 });
  near(left.mean, 1); assert.equal(left.n, 4); near(left.p05, 1);
  const empty = U.regionStats(data, w, h, { x: 2, y: 2, w: 0.1, h: 0.1 });
  assert.equal(empty.n, 0);
});

test('contactGap: grounded shadow, light gap, no shadow', () => {
  const good = U.contactGap([0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5]);
  assert.equal(good.gap, false);
  assert.ok(good.contactStops < -3);
  const gap = U.contactGap([0.45, 0.4, 0.05, 0.06, 0.3, 0.45, 0.5, 0.5]); // a bright band at the base before it darkens
  assert.equal(gap.gap, true);
  // quantisation noise in deep shadow (0.0018 → 0.0014) is not a gap
  const noisy = U.contactGap([0.0018, 0.0014, 0.0017, 0.0021, 0.0029, 0.0039, 0.0052, 0.007, 0.0095, 0.0137, 0.0238, 0.0384, 0.0555, 0.0725]);
  assert.equal(noisy.gap, false);
  // a real gap is still caught even when the shadow behind is very dark
  assert.equal(U.contactGap([0.07, 0.06, 0.002, 0.001, 0.003, 0.02, 0.05, 0.07]).gap, true);
  const none = U.contactGap([0.5, 0.5, 0.5, 0.5]);
  assert.equal(none.gap, false);
  near(none.contactStops, 0);
});

test('PCSS: packs light parameters into shadow.radius', () => {
  // sun: angle 0.0093 rad, frustum 90 m, depth 200 m
  const r = U.pcssEncode(0.0093, 90, 200);
  assert.ok(r >= 1000);
  const d = U.pcssDecode(r);
  near(d.angle, 0.009, 1e-12); // rounded to mrad
  near(d.c, 0.45, 2e-3);
  assert.equal(U.pcssDecode(3), null); // plain PCF
  // softbox 0.9 m at 1.3 m, frustum 0.9 m, depth 1 m: c off by at most ~7 %
  const s = U.pcssDecode(U.pcssEncode(0.9 / 1.3, 0.9, 1.0));
  near(s.angle, 0.692, 1e-12);
  assert.ok(Math.abs(s.c - 0.9) / 0.9 < 0.08, `c = ${s.c}`);
  // long golden-hour shadow: 8 m house, sun at 6°, tip ~77 m from the eave → blur ~0.7 m on a 90 m frustum
  const uv = U.pcssPenumbraUV(0.6, 0.6 - 77 / 200, 0.0093, 90 / 200);
  near(uv * 90, 0.0093 * 77, 1e-9);
  assert.equal(U.pcssPenumbraUV(0.2, 0.3, 0.01, 1), 0); // occluder behind: not negative
});

test('presentation image: contrast curve and stops of compensation needed', () => {
  near(U.gradeCurve(0), 0); near(U.gradeCurve(1), 1); near(U.gradeCurve(0.5), 0.5);
  near(U.gradeCurve(0.3, 0), 0.3);
  assert.ok(U.gradeCurve(0.25) < 0.25 && U.gradeCurve(0.75) > 0.75, 'darks darker, lights lighter');
  let prev = -1;
  for (let x = 0; x <= 1.0001; x += 0.05) { const y = U.gradeCurve(x, 0.5); assert.ok(y >= prev - 1e-12, 'monotonic'); prev = y; }
  near(U.stopsToTarget(0.5, 0.5), 0);
  assert.ok(U.stopsToTarget(0.45, 0.8) > 1 && U.stopsToTarget(0.45, 0.8) < 2, 'p95 0.45 → 0.8 needs more than 1 stop');
  assert.ok(U.stopsToTarget(0.9, 0.8) < 0);
});
