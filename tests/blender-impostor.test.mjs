// Tests for the relightable model impostor set: plugin/scenewright/skills/scenewright-models/templates/blender/impostor_*.py
// Run: node --test "tests/*.test.mjs"
// - Group 1 (pure functions: coordinate frames, channel packing, colour dilation, labels, face classification): needs Python with numpy — prefer the Python
//   bundled with Blender, else system python3 with numpy; with neither (CI), skipped.
// - Group 2 (full pipeline on a test model built inside the test, known dimensions): needs the `blender` command and the Python
//   bundled with Blender (numpy + OpenImageIO); skipped if missing. Small images (128 px, 2×2 samples) to run in about 30 s on CPU.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, readdirSync, realpathSync, copyFileSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectFile } from '../plugin/scenewright/skills/scenewright-models/templates/glb-inspect.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const T = join(HERE, '../plugin/scenewright/skills/scenewright-models/templates/blender');

function onPath(cmd) {
  for (const d of (process.env.PATH || '').split(delimiter)) {
    const p = join(d, cmd);
    try { if (statSync(p).isFile()) return p; } catch { /* missing */ }
  }
  return null;
}
const blenderBin = onPath('blender');
const hasBlender = !!blenderBin && spawnSync('blender', ['-b', '--factory-startup', '--version'], { stdio: 'ignore' }).status === 0;
function blenderPython() {
  if (!blenderBin) return null;
  const dir = dirname(realpathSync(blenderBin));
  for (const v of readdirSync(dir)) {
    const bin = join(dir, v, 'python', 'bin');
    if (!existsSync(bin)) continue;
    const py = readdirSync(bin).find((f) => /^python3(\.\d+)?$/.test(f));
    if (py) return join(bin, py);
  }
  return null;
}
const bpy = blenderPython();
const numpyPy = bpy || (spawnSync('python3', ['-I', '-c', 'import numpy'], { stdio: 'ignore' }).status === 0 ? 'python3' : null);
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000, maxBuffer: 64 << 20 });
const bl = (script, ...args) => run('blender', ['-b', '--factory-startup', '--disable-autoexec', '-P', script.includes('/') ? script : join(T, script), '--', ...args]);
const py = (...args) => run(bpy, ['-I', '-B', ...args]);

// ------------------------------------------------------------------ group 1: pure functions
test('impostor_core: pure functions (Python + numpy)', { skip: numpyPy ? false : 'no Python with numpy' }, async (t) => {
  const res = JSON.parse(run(numpyPy, ['-I', '-B', join(HERE, 'impostor_core_check.py'), T]).trim().split('\n').pop());
  assert.ok(Object.keys(res).length >= 14, JSON.stringify(res));
  for (const [name, r] of Object.entries(res)) await t.test(name, () => assert.equal(r, 'ok'));
});

// ------------------------------------------------------------------ group 2: full pipeline on the test model
const full = { skip: hasBlender && bpy ? false : 'no blender (or the Python bundled with Blender)' };
const W = {};
before(() => {
  if (full.skip) return;
  const d = mkdtempSync(join(tmpdir(), 'impostor-'));
  Object.assign(W, { d, work: join(d, 'work'), assets: join(d, 'assets'), model: join(d, 'm.glb') });
  bl(join(HERE, 'impostor_testmodel.py'), W.model);
  W.bakeLog = bl('impostor_bake.py', W.model, W.work, '--views', '0:0:front,30:20:oblique', '--height-px', '128', '--ss', '2',
    '--pad', '4', '--ao-samples', '8', '--albedo');
  // labels from colour classification + geometry rules (no render), kept to compare with labels from materials
  writeFileSync(join(d, 'cfg.json'), JSON.stringify({
    default: 1, rules: [
      { id: 1, name: 'red', when: { hue: [10, 70], C: [20, null] } },
      { id: 2, name: 'xanh lá', when: { hue: [100, 180], C: [20, null] } },
      { id: 3, name: 'blue', when: { hue: [-150, -20], C: [20, null] } },
      { id: 3, name: 'hat (geometry)', when: { y: [0.5398, null] }, lock: true },
    ], merge_small_m2: 1e-4,
  }));
  W.classifyLog = bl('impostor_labels.py', W.work, '--source', 'classify', '--config', join(d, 'cfg.json'), '--no-render');
  copyFileSync(join(W.work, 'labels_faces.npy'), join(W.work, 'labels_classify.npy'));
  writeFileSync(join(d, 'map.json'), JSON.stringify({ body: 1, head: 2, hat: 3 }));
  W.labelLog = bl('impostor_labels.py', W.work, '--source', 'material', '--map', join(d, 'map.json'));
  copyFileSync(join(W.work, 'labels_faces.npy'), join(W.work, 'labels_material.npy'));
  // lossless albedo so colour dilation can be checked to each level (default is lossy WebP q90 for albedo)
  W.postLog = py(join(T, 'impostor_post.py'), W.work, W.assets, '--albedo-quality', '0');
  W.proxyLog = bl('impostor_proxy.py', W.work, join(W.assets, 'proxy.glb'), '--tris', '1000');
  W.jsonLog = run(bpy, ['-I', '-B', join(T, 'impostor_json.py'), W.work, W.assets, '--asset', 'test model']);
  bl('impostor_verify.py', W.work, join(W.assets, 'impostor.json'), join(W.work, 'verify.json'));
  W.J = JSON.parse(readFileSync(join(W.assets, 'impostor.json'), 'utf8'));
  W.A = JSON.parse(py(join(HERE, 'impostor_analyze.py'), T, W.work, W.assets).trim().split('\n').pop());
  W.V = JSON.parse(readFileSync(join(W.work, 'verify.json'), 'utf8'));
});
after(() => { if (W.d && !process.env.TB_KEEP) rmSync(W.d, { recursive: true, force: true }); });   // TB_KEEP=1 to keep the images

test('impostor: coverage matches the analytic silhouette (front view)', full, () => {
  const f = W.A.front;
  assert.ok(f.iou_analytic > 0.97, `IoU ${f.iou_analytic}`);
  assert.ok(Math.abs(f.area_ratio - 1) < 0.01, `area ratio (coverage sum / analytic) ${f.area_ratio}`);
});

test('impostor: unit normals, facing the camera, match the sphere', full, () => {
  for (const k of ['front', 'oblique']) {
    assert.equal(W.A[k].rg_outside_unit_disc_px, 0, k);
    assert.ok(W.A[k].normal_facing_camera_frac > 0.97, `${k} ${W.A[k].normal_facing_camera_frac}`);
  }
  const f = W.A.front;
  assert.ok(f.box_nz_min > 0.99, `box face nz ${f.box_nz_min}`);
  assert.ok(f.sphere_normal_deg_mean < 2 && f.sphere_normal_deg_max < 6, `sphere error mean ${f.sphere_normal_deg_mean}°, max ${f.sphere_normal_deg_max}°`);
});

test('impostor: near/far enclose everything and depth reconstructs the 3D points', full, () => {
  const f = W.A.front;
  assert.ok(f.near_m <= -0.12 && f.near_m > -0.13, `near ${f.near_m}`);
  assert.ok(f.far_m >= -0.01 && f.far_m < 0.01, `far ${f.far_m}`);
  assert.ok(f.box_depth_maxerr < 0.002, `box face depth error ${f.box_depth_maxerr}`);
  assert.ok(f.box_point_z_maxerr < 0.002, `reconstructed point error ${f.box_point_z_maxerr}`);
  assert.ok(Math.abs(f.sphere_center_depth + 0.12) < 0.003, `sphere centre ${f.sphere_center_depth}`);
  assert.ok(f.sphere_depth_mae < 0.002, `sphere MAE ${f.sphere_depth_mae}`);
});

test('impostor: AO in [0, 1], open faces ≈ 1, contact areas darker', full, () => {
  for (const k of ['front', 'oblique']) assert.ok(W.A[k].ao_min >= 0 && W.A[k].ao_max <= 1, k);
  assert.ok(W.A.front.ao_open_box_mean > 0.93, `AO open faces ${W.A.front.ao_open_box_mean}`);
  assert.ok(W.A.oblique.ao_min < 0.85, `no occlusion found (sphere touching box): ${W.A.oblique.ao_min}`);
});

test('impostor: colour dilation leaves no empty pixels around the edge; beyond the radius is the fill value', full, () => {
  for (const k of ['front', 'oblique']) {
    const a = W.A[k];
    assert.equal(a.ring_bad_normal_ao, 0, `${k} normal_ao`);
    assert.equal(a.ring_bad_depth, 0, `${k} depth`);
    assert.equal(a.ring_bad_albedo, 0, `${k} albedo`);
    assert.equal(a.outside_not_fill_px, 0, `${k} ngoài bán kính`);
  }
});

test('impostor: labels from material slots, 0 pixels off coverage; colour classification + geometry rules give the same labels', full, () => {
  for (const k of ['front', 'oblique']) {
    assert.equal(W.A[k].label_zero_on_coverage_px, 0, k);
    assert.deepEqual(W.A[k].label_ids, [1, 2, 3], k);
    assert.equal(W.J.sets[k].bake.label_coverage_mismatch_px, 0, k);
  }
  const f = W.A.front;
  assert.equal(f.label_box_ok, 1); assert.equal(f.label_head_ok, 1); assert.equal(f.label_hat_ok, 1);
  assert.deepEqual(W.J.labels.ids, { 0: 'background', 1: 'body', 2: 'head', 3: 'hat' });
  assert.equal(W.A.classify_vs_material_faces_diff, 0, W.classifyLog.split('\n').filter((l) => l.startsWith('LABEL')).join('\n'));
});

test('impostor.json: 4 quad corners project onto the model bounds, plane through the pivot, UV of origin O', full, () => {
  const J = W.J;
  assert.equal(J.main_set, 'front');
  assert.deepEqual(Object.keys(J.sets), ['front', 'oblique']);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const box = []; // real vertices of the test model (frame L): 8 body box corners + 8 hat corners; the sphere is checked separately by centre ± radius
  for (const x of [-0.2, 0.2]) for (const y of [0, 0.3]) for (const z of [-0.1, 0.1]) box.push([x, y, z]);
  for (const x of [-0.04, 0.04]) for (const y of [0.54, 0.58]) for (const z of [-0.04, 0.04]) box.push([x, y, z]);
  for (const [k, s] of Object.entries(J.sets)) {
    const c = s.pivot.quad_corners_L, vb = s.view_basis_L, mpp = s.meters_per_px, pad = s.bake.pad_px;
    for (const f of Object.values(s.files)) assert.ok(existsSync(join(W.assets, f)), f);
    // corners consistent with centre, basis and size
    const ctr = c.bottom_left.map((v, i) => (v + c.top_right[i]) / 2);
    assert.ok(Math.hypot(...sub(ctr, s.pivot.quad_center_L)) < 1e-4, `${k} centre`);
    assert.ok(Math.abs(dot(sub(c.bottom_right, c.bottom_left), vb.right) - s.quad_width_m) < 1e-4, `${k} width`);
    assert.ok(Math.abs(dot(sub(c.top_left, c.bottom_left), vb.up) - s.quad_height_m) < 1e-4, `${k} cao`);
    assert.ok(Math.abs(dot(sub(s.pivot.quad_center_L, s.pivot.pivot_L), vb.view_dir)) < 1e-4, `${k} plane through pivot`);
    assert.ok(Math.abs(s.quad_height_m / s.height_px - mpp) < 1e-8 && Math.abs(s.quad_width_m / s.width_px - mpp) < 1e-8);
    // project the bounds onto the quad: from the bottom-left corner, in pixels
    const px = (p) => [dot(sub(p, c.bottom_left), vb.right) / mpp, s.height_px - dot(sub(p, c.bottom_left), vb.up) / mpp];
    const P = box.map(px);
    const sc = px([0, 0.42, 0]), rp = 0.12 / mpp;           // sphere: orthographic projection to a disc, centre sc, radius rp
    P.push([sc[0] - rp, sc[1]], [sc[0] + rp, sc[1]], [sc[0], sc[1] - rp], [sc[0], sc[1] + rp]);
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    assert.ok(Math.min(...xs) >= pad - 0.6 && s.width_px - Math.max(...xs) >= pad - 0.6, `${k} ngang ${Math.min(...xs)} ${Math.max(...xs)}`);
    assert.ok(Math.min(...ys) >= pad - 0.6 && Math.max(...ys) <= s.height_px - pad + 0.6, `${k} vertical ${Math.min(...ys)} ${Math.max(...ys)}`);
    // fitted axis (height): the silhouette touches the top or bottom padding exactly (polygonal sphere error < 0.6 px)
    assert.ok(Math.abs(Math.min(...ys) - pad) < 0.6 || Math.abs(Math.max(...ys) - (s.height_px - pad)) < 0.6, `${k} does not touch padding`);
    if (k === 'front') { // front view: bounds fill exactly the inside of the padding
      assert.ok(Math.abs(Math.min(...ys) - pad) < 0.01 && Math.abs(Math.max(...ys) - (s.height_px - pad)) < 0.01, `vertical ${ys}`);
      assert.ok(Math.abs(Math.min(...xs) - (s.width_px - Math.max(...xs))) < 0.01, 'centred');
      assert.ok(Math.abs(s.pivot.uv_of_origin_O[1] - pad / s.height_px) < 1e-4, `uv of O ${s.pivot.uv_of_origin_O}`);
    }
    // rotation direction matches the view name: oblique az 30 el 20
    if (k === 'oblique') {
      const az = (30 * Math.PI) / 180, el = (20 * Math.PI) / 180;
      const toCam = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
      assert.ok(Math.abs(dot(toCam, vb.toward_camera) - 1) < 1e-4, 'toward_camera');
    }
  }
});

test('impostor: combined check impostor_verify.py re-reads the delivered files', full, () => {
  for (const [k, v] of Object.entries(W.V)) {
    assert.ok(v.vertices_on_coverage_pct >= 99.9, `${k} ${JSON.stringify(v)}`);
    assert.ok(v.bbox_px_diff <= 1, `${k} bounds off by ${v.bbox_px_diff}`);
    assert.ok(v.vertices_in_front_pct <= 0.5, `${k} vertices in front of stored surface ${v.vertices_in_front_pct}`);
    assert.equal(v.label_zero_on_coverage_px, 0, k);
  }
});

test('impostor_proxy: coarse proxy within the triangle budget, keeps the bounds', full, async () => {
  const rep = JSON.parse(readFileSync(join(W.work, 'proxy.json'), 'utf8'));
  assert.ok(rep.source_triangles > 3000, `test model must be heavy enough: ${rep.source_triangles}`);
  assert.ok(rep.triangles <= 1000 && rep.triangles >= 700, `${rep.triangles}`);
  assert.ok(rep.bbox_shrink_max_m < 0.005, `bounds off by ${rep.bbox_shrink_max_m}`);
  const g = await inspectFile(join(W.assets, 'proxy.glb'));   // counted independently with glb-inspect.mjs
  assert.equal(g.triangles, rep.triangles);
  assert.equal(g.materials, 0);
  assert.equal(W.J.proxy.triangles, rep.triangles);
});
