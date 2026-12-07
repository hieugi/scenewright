// Tests for the toolkit's PNG reader/writer and frame metrics (scenewright-director/scripts/lib).
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodePNG, encodePNG, resize, crop } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/png.mjs';
import { measure, check, loadRanges, calibrate, de2000, rgb2lab, lab2rgb, paletteFromHexes, paletteDistance, imageDiff, grayStats, orbitStability } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/measure-core.mjs';

const make = (w, h, fn) => { const d = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y).map((v) => Math.max(0, Math.min(255, Math.round(v)))), 3 * (y * w + x)); return { width: w, height: h, data: d }; };
// a checker of soft-edged squares; `blur(y)` widens the edge per row (a tilt-shift stand-in)
const checker = (w, h, blur = () => 0.5) => make(w, h, (x, y) => { const b = blur(y), sx = Math.sin((x / 24) * Math.PI), sy = Math.sin((y / 24) * Math.PI), v = 0.5 + 0.5 * Math.tanh((sx * sy * 6) / b); return [40 + 170 * v, 60 + 150 * v, 50 + 120 * v]; });

test('PNG encode/decode round trip is lossless', () => {
  const img = make(37, 21, (x, y) => [x * 7, y * 11, (x * y) % 256]);
  const back = decodePNG(encodePNG(img));
  assert.equal(back.width, 37); assert.equal(back.height, 21); assert.deepEqual([...back.data], [...img.data]);
});

test('resize area-averages and crop clamps', () => {
  const img = make(4, 2, (x) => (x < 2 ? [0, 0, 0] : [200, 200, 200]));
  const r = resize(img, 2, 1); assert.deepEqual([...r.data], [0, 0, 0, 200, 200, 200]);
  const c = crop(img, 3, 1, 10, 10); assert.equal(c.width, 1); assert.equal(c.height, 1);
});

test('CIEDE2000 matches the Sharma reference pair', () => {
  assert.ok(Math.abs(de2000([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-3);
  const lab = rgb2lab(0.2, 0.5, 0.8), rgb = lab2rgb(lab);
  assert.ok(Math.abs(rgb[0] - 0.2) < 1e-4 && Math.abs(rgb[2] - 0.8) < 1e-4);
});

test('measure is deterministic and reads exposure', () => {
  const img = checker(320, 180), a = measure(img), b = measure(img);
  assert.deepEqual(a.metrics, b.metrics);
  assert.ok(a.metrics.lumaP5 < 0.25 && a.metrics.lumaP95 > 0.6);
  const white = make(320, 180, () => [255, 255, 255]);
  assert.ok(measure(white).metrics.clipPct > 99);
});

test('sharp band: a frame blurred top and bottom has a narrower band and more tilt-shift than a sharp one', () => {
  const sharp = measure(checker(480, 270)).metrics;
  const tilt = measure(checker(480, 270, (y) => 0.5 + 20 * Math.abs(y / 270 - 0.5) ** 2)).metrics;
  assert.ok(sharp.peakBlur < 1.6, `sharp peakBlur ${sharp.peakBlur}`);
  assert.ok(tilt.tiltShift > sharp.tiltShift, `tiltShift ${tilt.tiltShift} vs ${sharp.tiltShift}`);
  assert.ok(tilt.focusHeight < sharp.focusHeight, `focusHeight ${tilt.focusHeight} vs ${sharp.focusHeight}`);
});

test('shadow colour: tinted shadows read warmer than grey ones', () => {
  const warm = make(200, 120, (x) => (x < 100 ? [90, 50, 25] : [230, 220, 200]));
  const grey = make(200, 120, (x) => (x < 100 ? [55, 55, 55] : [230, 220, 200]));
  const w = measure(warm).metrics, g = measure(grey).metrics;
  assert.ok(w.shadowWarmth > 0.2 && Math.abs(g.shadowWarmth) < 0.02);
  assert.ok(w.shadowChroma > g.shadowChroma + 10);
});

test('gates: day profile warns on crushed blacks and clipping; target tolerance warns on drift', () => {
  const r = loadRanges('day');
  const rows = check({ lumaP5: 0.0, clipPct: 5, lumaP50: 0.4 }, r);
  assert.equal(rows.find((x) => x.metric === 'lumaP5').status, 'WARN');
  assert.match(rows.find((x) => x.metric === 'clipPct').note, /blown pixels/);
  const drift = check({ lumaP50: 0.6 }, r, { lumaP50: 0.4 });
  assert.equal(drift.find((x) => x.metric === 'lumaP50').status, 'WARN');
  assert.equal(check({ lumaP50: 0.45 }, r, { lumaP50: 0.4 }).find((x) => x.metric === 'lumaP50').status, 'PASS');
});

test('calibrate: approved frames pass their own ranges, a far frame warns', () => {
  const a = measure(checker(320, 180)).metrics, b = measure(checker(320, 180, () => 0.8)).metrics;
  const ranges = loadRanges('day', calibrate([a, b]));
  assert.equal(check(a, ranges).filter((x) => x.status === 'WARN').length, 0);
  const dark = measure(make(320, 180, (x, y) => [10 + (x % 7), 10, 12 + (y % 5)])).metrics;
  assert.ok(check(dark, ranges).filter((x) => x.status === 'WARN').length >= 3);
});

test('written palette distance is small for a frame made of its colours', () => {
  const img = make(120, 60, (x) => (x < 60 ? [200, 120, 60] : [40, 90, 70]));
  const d = paletteDistance(measure(img).extra.palette, paletteFromHexes('#C8783C,#285A46'), true);
  assert.ok(d.paletteDE < 2, `dE ${d.paletteDE}`);
});

test('imageDiff: identical frames are bit-exact, one changed pixel shows in maxDiff, PSNR and pctGt', () => {
  const a = checker(160, 90), same = imageDiff(a, checker(160, 90));
  assert.deepEqual([same.maxDiff, same.psnr, same.pctGt, same.mad], [0, 99.99, 0, 0]);
  const b = { ...a, data: Uint8Array.from(a.data) }; b.data[0] = (b.data[0] + 40) % 256;
  const d = imageDiff(a, b);
  assert.equal(d.maxDiff, 40); assert.ok(Math.abs(d.pctGt - 100 / (160 * 90)) < 1e-3, `pctGt ${d.pctGt}`);
  assert.ok(d.psnr > 50 && d.psnr < 99.99, `psnr ${d.psnr}`);
  const r = { ...a, data: a.data.map((v) => Math.min(255, v + 1)) };   // rounding-level drift
  assert.ok(imageDiff(a, r).pctGt === 0 && imageDiff(a, r).maxDiff <= 1);
  assert.throws(() => imageDiff(a, checker(80, 45)), /size differs/);
});

test('grayStats: strict grey reads 0, a colour leak or a magenta NaN marker is counted, dithering is tolerated', () => {
  const grey = make(64, 32, (x) => [x * 4, x * 4, x * 4]);
  assert.deepEqual([grayStats(grey).nonGrayPx, grayStats(grey).grayMax], [0, 0]);
  const dith = make(64, 32, (x, y) => [100 + ((x + y) % 2), 100, 101]);
  assert.equal(grayStats(dith).nonGrayPx, 0);
  const marked = make(64, 32, (x, y) => (x === 5 && y === 7 ? [255, 0, 255] : [90, 90, 90]));
  assert.equal(grayStats(marked).nonGrayPx, 1); assert.equal(grayStats(marked).grayMax, 255);
  assert.equal(measure(marked).metrics.nonGrayPx, 1);
});

test('orbitStability: smooth motion has a near-zero second difference, alternating speckle does not', () => {
  const ramp = (s) => make(96, 54, (x) => [(x + s) * 2, (x + s) * 2, (x + s) * 2]);
  const smooth = orbitStability([0, 1, 2, 3, 4].map(ramp));
  assert.ok(smooth.mad1 > 1.5 && smooth.mad2 < 0.01, JSON.stringify(smooth));
  const speck = (k) => make(96, 54, (x, y) => ((x * 7 + y * 3 + k) % 2 ? [200, 200, 200] : [40, 40, 40]));
  const flick = orbitStability([0, 1, 2, 3, 4].map(speck));
  assert.ok(flick.mad2 > 100 && flick.pctD2 > 90, JSON.stringify(flick));
  assert.throws(() => orbitStability([ramp(0)]), /at least 2/);
});
