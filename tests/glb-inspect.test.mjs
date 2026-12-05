// Tests for plugin/scenewright/skills/scenewright-models/templates/glb-inspect.mjs — run: node --test "tests/*.test.mjs"
// Builds small GLB/glTF files inside the test (no sample files): checks triangle counts per draw, world bbox,
// image size reading, unit guessing, budgets, .gltf files with an external .bin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as G from '../plugin/scenewright/skills/scenewright-models/templates/glb-inspect.mjs';

// ---- build data
function pngHeader(w, h) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w); dv.setUint32(20, h);
  b[24] = 8; b[25] = 6;
  return b;
}
function jpegHeader(w, h) {
  // SOI, APP0 (length 16), SOF0
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(14).fill(0), 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0]);
}
function webpVp8x(w, h) {
  const b = new Uint8Array(30);
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
  const W = w - 1, H = h - 1;
  b.set([W & 255, (W >> 8) & 255, (W >> 16) & 255, H & 255, (H >> 8) & 255, (H >> 16) & 255], 24);
  return b;
}
const pad4 = (n) => (n + 3) & ~3;

// One triangle (x 0..1, y 0..2, z 0) + a 512×256 PNG image in BIN; mesh used by 2 nodes
function buildGlb({ withMinMax = true, nodeExtra = {} } = {}) {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0]);
  const img = pngHeader(512, 256);
  const binLen = pad4(pos.byteLength) + pad4(img.byteLength);
  const bin = new Uint8Array(binLen);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(img, pad4(pos.byteLength));
  const json = {
    asset: { version: '2.0', generator: 'test' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { mesh: 0, ...nodeExtra },
      { mesh: 0, translation: [10, 0, 0], scale: [2, 2, 2] },
    ],
    meshes: [{ name: 'tri', primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 1, mimeType: 'image/png', name: 'albedo' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', ...(withMinMax ? { min: [0, 0, 0], max: [1, 2, 0] } : {}) }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pad4(pos.byteLength), byteLength: img.byteLength },
    ],
    buffers: [{ byteLength: binLen }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jsLen = pad4(js.length);
  const jsPadded = new Uint8Array(jsLen).fill(0x20); jsPadded.set(js);
  const total = 12 + 8 + jsLen + 8 + binLen;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsLen, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jsPadded, 20);
  dv.setUint32(20 + jsLen, binLen, true); dv.setUint32(24 + jsLen, 0x004e4942, true); out.set(bin, 28 + jsLen);
  return out;
}

test('parseGlb reads JSON + BIN, rejects non-GLB files', () => {
  const { json, bin } = G.parseGlb(buildGlb());
  assert.equal(json.asset.generator, 'test');
  assert.ok(bin.byteLength >= 36);
  assert.throws(() => G.parseGlb(new Uint8Array(32)), /magic/);
});

test('imageSize: PNG, JPEG, WebP VP8X; garbage → null', () => {
  assert.deepEqual(G.imageSize(pngHeader(2048, 1024)), { w: 2048, h: 1024, format: 'png' });
  assert.deepEqual(G.imageSize(jpegHeader(4096, 3000)), { w: 4096, h: 3000, format: 'jpeg' });
  assert.deepEqual(G.imageSize(webpVp8x(8192, 8192)), { w: 8192, h: 8192, format: 'webp' });
  assert.equal(G.imageSize(new Uint8Array(40)), null);
  assert.equal(G.imageSize(undefined), null);
});

test('inspect: triangles per draw, world bbox including node transforms, textures', () => {
  const { json, bin } = G.parseGlb(buildGlb());
  const r = G.inspect({ json, buffers: [bin] });
  assert.equal(r.uniqueTriangles, 1);
  assert.equal(r.triangles, 2); // mesh used by 2 nodes
  assert.equal(r.drawCalls, 1);
  // node 0: x 0..1, y 0..2 ; node 1: x 10..12, y 0..4
  assert.deepEqual(r.bbox.min, [0, 0, 0]);
  assert.deepEqual(r.bbox.max, [12, 4, 0]);
  assert.equal(r.textures.length, 1);
  assert.equal(r.textures[0].w, 512);
  assert.equal(r.maxTexture, 512);
  assert.ok(r.textureMB > 0.6 && r.textureMB < 0.8); // 512×256×4×1,33
  assert.ok(r.warnings.some((w) => /UV/.test(w)));
  assert.ok(r.warnings.some((w) => /normals/.test(w)));
});

test('inspect: missing min/max are computed from the buffer; node quaternion rotation is applied to the bbox', () => {
  const s = Math.SQRT1_2; // xoay 90° quanh Z: (x,y) → (−y,x)
  const { json, bin } = G.parseGlb(buildGlb({ withMinMax: false, nodeExtra: { rotation: [0, 0, s, s] } }));
  const r = G.inspect({ json, buffers: [bin] });
  assert.ok(Math.abs(r.bbox.min[0] - -2) < 1e-6);
  assert.ok(Math.abs(r.bbox.max[1] - 4) < 1e-6);
});

test('quantised positions (int16 normalized, KHR_mesh_quantization) are converted to real values before node scale is applied', () => {
  const { json, bin } = G.parseGlb(buildGlb());
  json.accessors[0] = { ...json.accessors[0], componentType: 5122, normalized: true, min: [0, 0, 0], max: [32767, 16384, 0] };
  json.nodes = [{ mesh: 0, scale: [2, 2, 2] }];
  json.scenes = [{ nodes: [0] }];
  const r = G.inspect({ json, buffers: [bin] });
  assert.ok(Math.abs(r.bbox.max[0] - 2) < 1e-6);
  assert.ok(Math.abs(r.bbox.max[1] - 1) < 1e-3);
});

test('EXT_mesh_gpu_instancing multiplies triangles but stays 1 draw call', () => {
  const { json, bin } = G.parseGlb(buildGlb());
  json.accessors.push({ componentType: 5126, count: 100, type: 'VEC3' });
  json.nodes = [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } } } }];
  json.scenes = [{ nodes: [0] }];
  const r = G.inspect({ json, buffers: [bin] });
  assert.equal(r.triangles, 100);
  assert.equal(r.drawCalls, 1);
});

test('Z-up warning only when Z is clearly longer than both Y and X (not for flat objects like cakes or plates)', () => {
  const zwarn = (max) => {
    const { json, bin } = G.parseGlb(buildGlb());
    json.accessors[0].max = max;
    json.nodes = [{ mesh: 0 }]; json.scenes = [{ nodes: [0] }];
    return G.inspect({ json, buffers: [bin] }).warnings.some((w) => /Z-up/.test(w));
  };
  assert.equal(zwarn([0.24, 0.08, 0.24]), false); // cream cake
  assert.equal(zwarn([0.08, 0.08, 0.28]), true);  // bottle lying down
});

test('guessUnits: with a real size, matches a standard unit or a free scale; without one, guesses', () => {
  assert.equal(G.guessUnits(33, 0.33).unit, 'cm');
  assert.equal(G.guessUnits(330, 0.33).unit, 'mm');
  assert.equal(G.guessUnits(0.33, 0.33).unit, 'm');
  assert.equal(G.guessUnits(13, 0.33).unit, 'inch');
  const free = G.guessUnits(5, 0.33);
  assert.equal(free.unit, 'free');
  assert.ok(Math.abs(free.scale - 0.066) < 1e-9);
  assert.equal(G.guessUnits(45).unit, 'cm?');
  assert.equal(G.guessUnits(1.2).unit, 'm');
});

test('checkBudget: ok / warn / over, chia theo share', () => {
  const rep = { triangles: 400_000, drawCalls: 10, textureMB: 50, fileMB: 5, maxTexture: 8192 };
  const full = Object.fromEntries(G.checkBudget(rep, 'laptop', 1).map((b) => [b.key, b.level]));
  assert.equal(full.triangles, 'ok');
  assert.equal(full.maxTexture, 'over');
  const part = Object.fromEntries(G.checkBudget(rep, 'laptop', 0.5).map((b) => [b.key, b.level]));
  assert.equal(part.triangles, 'over'); // 400k > 250k × 1,5
  assert.throws(() => G.checkBudget(rep, 'khong-co'), /no budget/);
});

test('inspectFile: .gltf with external .bin; a missing .bin warns, does not throw', async () => {
  const { json, bin } = G.parseGlb(buildGlb());
  const dir = await mkdtemp(join(tmpdir(), 'glb-inspect-'));
  json.buffers[0].uri = 'model.bin';
  await writeFile(join(dir, 'model.gltf'), JSON.stringify(json));
  await writeFile(join(dir, 'model.bin'), bin);
  const r = await G.inspectFile(join(dir, 'model.gltf'), { budget: 'laptop', realSize: 12 });
  assert.equal(r.triangles, 2);
  assert.equal(r.units.unit, 'm');
  assert.ok(r.budget.every((b) => b.level === 'ok'));
  assert.ok(r.fileBytes > 100);
  json.buffers[0].uri = 'mat-tich.bin';
  await writeFile(join(dir, 'broken.gltf'), JSON.stringify(json));
  const r2 = await G.inspectFile(join(dir, 'broken.gltf'));
  assert.ok(r2.warnings.some((w) => /unreadable buffer/.test(w)));
  assert.match(G.formatReport(r2), /Triangles 2/);
});

test('inspectFile reads .glb and formatReport includes budgets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'glb-inspect-'));
  await writeFile(join(dir, 'm.glb'), buildGlb());
  const r = await G.inspectFile(join(dir, 'm.glb'), { budget: 'mobile', share: 0.1 });
  assert.equal(r.triangles, 2);
  assert.match(G.formatReport(r), /Budget/);
});
