// Tests for plugin/scenewright/skills/scenewright-models/templates/blender/*.py — run: node --test "tests/*.test.mjs"
// Needs the `blender` command (the dev machine has Blender 5.2.4); without it (CI) the whole group is skipped.
// Checks: build_template builds + exports + manifest; render_views IoU against its own images; measure_ref measures the right height;
// convert.py removes a loose ground piece, converts cm → m, smooths an OBJ without normals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const T = join(dirname(fileURLToPath(import.meta.url)), '../plugin/scenewright/skills/scenewright-models/templates/blender');
const hasBlender = spawnSync('blender', ['-b', '--factory-startup', '--version'], { stdio: 'ignore' }).status === 0;
const opts = { skip: hasBlender ? false : 'no blender command' };
const bl = (script, ...args) =>
  execFileSync('blender', ['-b', '--factory-startup', '--disable-autoexec', '-P', join(T, script), '--', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000 });

test('build_template: builds, merges by material, manifest has the right size, exports GLB', opts, () => {
  const out = mkdtempSync(join(tmpdir(), 'bt-'));
  bl('build_template.py', out);
  const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  for (const d of Object.values(m.dims)) assert.ok(d.ok, JSON.stringify(m.dims));
  assert.equal(m.nonmanifold_edges, 0);
  assert.equal(m.bottom_z, 0);
  assert.ok(existsSync(join(out, 'vat_mau.glb')) && existsSync(join(out, 'vat_mau.blend')));
});

test('render_views against its own images (IoU ≈ 1); measure_ref measures the right height', opts, () => {
  const out = mkdtempSync(join(tmpdir(), 'rv-'));
  bl('build_template.py', join(out, 'm'));
  const glb = join(out, 'm', 'vat_mau.glb');
  bl('render_views.py', glb, join(out, 'ref'), '--views', 'front,side', '--size', '256', '--samples', '4', '--textured', '--bg', '0.1,0.35,0.15'); // contrasting background: the sample object is grey metal
  const log = bl('render_views.py', glb, join(out, 'v'), '--views', 'front,side', '--size', '256', '--samples', '4',
    '--ref', `front=${join(out, 'ref', 'front.png')},side=${join(out, 'ref', 'side.png')}`);
  const r = JSON.parse(readFileSync(join(out, 'v', 'report.json'), 'utf8'));
  for (const v of ['front', 'side']) assert.ok(r.views[v].iou > 0.95, `${v} ${r.views[v].iou}\n${log}`);
  assert.ok(Math.abs(r.size_m.height - 0.23) < 0.005);
  const meas = bl('measure_ref.py', join(out, 'ref', 'front.png'), '--height', '0.23', '--rows', '4', '--json', join(out, 'meas.json'));
  const j = JSON.parse(readFileSync(join(out, 'meas.json'), 'utf8'));
  assert.ok(Math.abs(j.bbox_m.width - 0.30) < 0.012, meas); // box 0.30 × 0.23 seen from the front
});

test('convert.py: OBJ in cm, no normals, with a loose ground piece → GLB in metres, ground removed, smooth', opts, () => {
  const out = mkdtempSync(join(tmpdir(), 'cv-'));
  // box 10×10×20 cm (Z up) + loose 40 cm ground disc under it
  const v = [], f = [];
  for (const [x, y, z] of [[-5, -5, 0], [5, -5, 0], [5, 5, 0], [-5, 5, 0], [-5, -5, 20], [5, -5, 20], [5, 5, 20], [-5, 5, 20]]) v.push(`v ${x} ${y} ${z}`);
  f.push('f 1 4 3 2', 'f 5 6 7 8', 'f 1 2 6 5', 'f 2 3 7 6', 'f 3 4 8 7', 'f 4 1 5 8');
  const n = 24; v.push('v 0 0 -0.2');
  for (let i = 0; i < n; i++) v.push(`v ${20 * Math.cos((i / n) * 2 * Math.PI)} ${20 * Math.sin((i / n) * 2 * Math.PI)} -0.2`);
  for (let i = 0; i < n; i++) f.push(`f 9 ${10 + i} ${10 + ((i + 1) % n)}`);
  writeFileSync(join(out, 'scan.obj'), v.join('\n') + '\n' + f.join('\n') + '\n');
  const log = bl('convert.py', join(out, 'scan.obj'), join(out, 'scan.glb'), '--scale', '0.01', '--rotate-x', '-90', '--remove-ground');
  assert.match(log, /removed \d+ vertices of detached ground pieces/);
  assert.match(log, /smoothed/);
  const m = /size \(m[^)]*\): ([\d.]+) × ([\d.]+) × ([\d.]+)/.exec(log);
  assert.ok(m, log);
  const [w, d, h] = m.slice(1).map(Number);
  assert.ok(Math.abs(w - 0.1) < 1e-3 && Math.abs(d - 0.1) < 1e-3 && Math.abs(h - 0.2) < 1e-3, `${w} ${d} ${h}`);
  assert.ok(existsSync(join(out, 'scan.glb')));
});
