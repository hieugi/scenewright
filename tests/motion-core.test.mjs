// Tests for scenewright-director scripts/lib/motion-core.mjs (jumps, line profiles) and the pure part of css-seek.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lumaStep, findJumps, lumaProfile, profileStats } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/motion-core.mjs';
import { denseTimes } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/css-seek.mjs';
import { writePNG } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/png.mjs';

const img = (w, h, f) => { const data = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y); data.set([v, v, v], (y * w + x) * 3); } return { width: w, height: h, data }; };

test('lumaStep: mean absolute luma difference, inside a crop', () => {
  const a = img(4, 4, () => 10), b = img(4, 4, (x) => (x < 2 ? 10 : 50));
  assert.ok(Math.abs(lumaStep(a, b) - 20) < 1e-6);
  assert.ok(Math.abs(lumaStep(a, b, [2, 0, 2, 4]) - 40) < 1e-6);
  assert.throws(() => lumaStep(a, img(2, 2, () => 0)));
});

test('findJumps: a pop far above the median is flagged; smooth motion and noise are not', () => {
  const smooth = [2, 2.1, 1.9, 2, 2.2, 2, 1.8, 2];
  assert.equal(findJumps(smooth).flagged.length, 0);
  const pop = [...smooth]; pop[4] = 14;
  assert.deepEqual(findJumps(pop).flagged.map((f) => f.index), [4]);
  assert.equal(findJumps([0.1, 0.2, 0.9, 0.1, 0.1]).flagged.length, 0, 'below the floor: noise on a still frame');
  assert.equal(findJumps(pop, { expected: [4] }).flagged.length, 0, 'a cut on purpose');
});

test('findJumps with a reference: a step the reference also takes is not a pop', () => {
  const steps = [2, 2, 12, 2, 2, 2], ref = [2, 2, 10, 2, 2, 2];
  assert.equal(findJumps(steps, { refSteps: ref }).flagged.length, 0);
  assert.deepEqual(findJumps(steps, { refSteps: [2, 2, 3, 2, 2, 2] }).flagged.map((f) => f.index), [2]);
  assert.throws(() => findJumps(steps, { refSteps: [1] }));
});

test('profile: width of a soft edge, a dark seam and a bright halo', () => {
  const ramp = img(40, 1, (x) => Math.round(Math.min(200, Math.max(20, 20 + (x - 10) * 9))));
  const s = profileStats(lumaProfile(ramp, 0, 0, 39, 0));
  assert.equal(s.start, 20); assert.equal(s.end, 200); assert.ok(s.width >= 15 && s.width <= 17, `width ${s.width}`);
  assert.equal(s.dip, 0); assert.equal(s.halo, 0);
  const seam = img(40, 1, (x) => (x === 20 ? 5 : x < 20 ? 60 : 180));
  assert.equal(profileStats(lumaProfile(seam, 0, 0, 39, 0)).dip, 55);
  const halo = img(40, 1, (x) => (x === 21 ? 230 : x < 20 ? 60 : 180));
  assert.equal(profileStats(lumaProfile(halo, 0, 0, 39, 0)).halo, 50);
});

test('denseTimes: every 1/120 s, inclusive, exact to the microsecond', () => {
  const t = denseTimes(1, 1.1);
  assert.equal(t.length, 13); assert.equal(t[0], 1); assert.equal(t.at(-1), 1.1); assert.equal(t[1], 1.008333);
  assert.throws(() => denseTimes(2, 1));
});

test('motion.mjs jumps: exit 1 on a pop, 0 without, and --expect excuses a cut', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'motion-'));
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../plugin/scenewright/skills/scenewright-director/scripts/motion.mjs');
  try {
    const vals = [40, 42, 44, 46, 120, 122, 124, 126];
    vals.forEach((v, i) => writePNG(path.join(dir, `t${(i / 120).toFixed(4)}.png`), img(16, 16, () => v)));
    const run = (...a) => spawnSync(process.execPath, [cli, 'jumps', dir, ...a], { encoding: 'utf8' });
    const r = run('--json'); assert.equal(r.status, 1);
    const o = JSON.parse(r.stdout); assert.equal(o.flagged.length, 1); assert.equal(o.flagged[0].index, 3);
    assert.equal(run('--expect=3').status, 0);
    assert.equal(spawnSync(process.execPath, [cli, 'jumps', path.join(dir, 'none')], { encoding: 'utf8' }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
