#!/usr/bin/env node
// glb-inspect.mjs — measure a glTF/GLB model BEFORE loading it into a scene: triangles, draw calls, textures, bbox, units,
// skins, animations, extensions that need decoders — then compare with the target machine's budget.
// Written for the scenewright-models skill, free to use. No dependencies (Node 22+).
//
// CLI:   node glb-inspect.mjs model.glb [--budget laptop] [--share 0.4] [--real-size 0.33] [--json]
//          --share      share of the whole-scene budget given to this model (0..1, default 1)
//          --real-size  real size (m) of the largest dimension — to infer units (cm/mm/inch) and the scale factor
// Import: import { inspectFile, inspect, parseGlb, checkBudget } from './glb-inspect.mjs'
//
// Triangles are counted PER DRAW (meshes reused by several nodes, EXT_mesh_gpu_instancing) — that is what the GPU pays for.

// ============================================================ budgets
// Starting points for the WHOLE SCENE at 1080p, ≥ 30 fps. 'laptop' = integrated-GPU laptop (the light profile, default).
// A starting point, not the truth: adjust to the fps measured on the real machine (HUD).
export const BUDGETS = {
  'laptop': { triangles: 500_000, drawCalls: 200, maxTexture: 2048, textureMB: 256, fileMB: 30 },
  'desktop': { triangles: 3_000_000, drawCalls: 1000, maxTexture: 4096, textureMB: 1024, fileMB: 100 },
  'mobile': { triangles: 150_000, drawCalls: 100, maxTexture: 1024, textureMB: 96, fileMB: 10 },
};

// Extensions that need a decoder / extra loader on the Three.js side
const EXT_NOTES = {
  KHR_draco_mesh_compression: 'needs DRACOLoader + separate wasm files (hard to ship as one file) — consider converting to meshopt',
  EXT_meshopt_compression: 'needs MeshoptDecoder (wasm embedded in the module, single-file friendly)',
  KHR_meshopt_compression: 'needs MeshoptDecoder (wasm embedded in the module, single-file friendly)',
  KHR_texture_basisu: 'needs KTX2Loader + Basis transcoder (separate wasm files)',
  EXT_texture_webp: 'needs WebP support (every modern browser)',
  KHR_materials_variants: 'has several material variants',
  EXT_mesh_gpu_instancing: 'mesh instancing (supported by GLTFLoader since Three.js r15x)',
};

// ============================================================ reading files
const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a, CHUNK_BIN = 0x004e4942;

// GLB (Uint8Array) → { json, bin }
export function parseGlb(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB (bad magic)');
  const version = dv.getUint32(4, true);
  if (version !== 2) throw new Error(`GLB version ${version}, only 2 is supported`);
  let off = 12, json = null, bin = null;
  while (off + 8 <= u8.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const chunk = u8.subarray(off + 8, off + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === CHUNK_BIN && !bin) bin = chunk;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

const isGlb = (u8) => u8.byteLength >= 4 && new DataView(u8.buffer, u8.byteOffset, 4).getUint32(0, true) === GLB_MAGIC;

function decodeDataUri(uri) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  return m[2] ? new Uint8Array(Buffer.from(m[3], 'base64')) : new TextEncoder().encode(decodeURIComponent(m[3]));
}

// Read a .glb or .gltf (+ .bin, external images) from disk → report. Node only.
export async function inspectFile(path, opts = {}) {
  const fs = await import('node:fs/promises');
  const { dirname, resolve } = await import('node:path');
  const raw = new Uint8Array(await fs.readFile(path));
  let json, buffers = [], fileBytes = raw.byteLength;
  const readUri = async (uri) => {
    const d = decodeDataUri(uri);
    if (d) return d;
    const p = resolve(dirname(path), decodeURIComponent(uri));
    try { const b = new Uint8Array(await fs.readFile(p)); fileBytes += b.byteLength; return b; }
    catch { return null; } // missing file → reported as a warning, not fatal
  };
  if (isGlb(raw)) {
    const g = parseGlb(raw); json = g.json;
    buffers = await Promise.all((json.buffers || []).map((b, i) => (i === 0 && !b.uri ? g.bin : readUri(b.uri))));
  } else {
    json = JSON.parse(new TextDecoder().decode(raw));
    buffers = await Promise.all((json.buffers || []).map((b) => (b.uri ? readUri(b.uri) : null)));
  }
  const images = await Promise.all((json.images || []).map((im) => (im.uri ? readUri(im.uri) : null)));
  return inspect({ json, buffers, images, fileBytes }, opts);
}

// ============================================================ image size from header
// bytes → { w, h, format } or null. Supports PNG, JPEG, WebP (VP8/VP8L/VP8X), KTX2.
export function imageSize(b) {
  if (!b || b.length < 24) return null;
  const be32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const le32 = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const le24 = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: be32(16), h: be32(20), format: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) { o++; continue; }
      const marker = b[o + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue; }
      const len = (b[o + 2] << 8) | b[o + 3];
      // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { w: (b[o + 7] << 8) | b[o + 8], h: (b[o + 5] << 8) | b[o + 6], format: 'jpeg' };
      o += 2 + len;
    }
    return null;
  }
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === 'VP8 ' && b.length >= 30) return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff, format: 'webp' };
    if (kind === 'VP8L' && b.length >= 25) {
      const v = le32(21);
      return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1, format: 'webp' };
    }
    if (kind === 'VP8X' && b.length >= 30) return { w: le24(24) + 1, h: le24(27) + 1, format: 'webp' };
    return null;
  }
  // KTX2: «KTX 20»
  if (b[0] === 0xab && b[1] === 0x4b && b[2] === 0x54 && b[3] === 0x58 && b[5] === 0x32 && b[6] === 0x30)
    return { w: le32(20), h: le32(24), format: 'ktx2' };
  return null;
}

// ============================================================ small matrix math (column-major, like glTF)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul4(a, b) {
  const r = new Array(16);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k];
    r[c * 4 + rr] = s;
  }
  return r;
}
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
const nodeMatrix = (n) => (n.matrix ? n.matrix.slice() : trs(n.translation, n.rotation, n.scale));
const xform = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

// ============================================================ accessor reading (only for min/max when the file lacks them)
const COMP = { 5120: [1, 'getInt8'], 5121: [1, 'getUint8'], 5122: [2, 'getInt16'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
// Integer accessors with normalized: true (KHR_mesh_quantization — gltf-transform/gltfpack quantize positions
// when compressing with meshopt): real value = integer / type max, clamped at −1 for signed types.
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const denorm = (a, v) => (a.normalized && NORM[a.componentType] ? Math.max(v / NORM[a.componentType], -1) : v);
function accessorMinMax(json, buffers, ai) {
  const a = json.accessors[ai];
  if (a.min && a.max) return { min: a.min.map((v) => denorm(a, v)), max: a.max.map((v) => denorm(a, v)) };
  const bv = json.bufferViews?.[a.bufferView], buf = bv && buffers[bv.buffer];
  if (!buf) return null; // compressed (draco/meshopt) or missing buffer
  const [size, getter] = COMP[a.componentType], n = NCOMP[a.type];
  const stride = bv.byteStride || size * n;
  const dv = new DataView(buf.buffer, buf.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0));
  const min = new Array(n).fill(Infinity), max = new Array(n).fill(-Infinity);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
    const v = denorm(a, dv[getter](i * stride + k * size, true));
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  return { min, max };
}

// ============================================================ analysis
function primTriangles(json, p) {
  const mode = p.mode ?? 4;
  const count = p.indices != null ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION]?.count ?? 0;
  if (mode === 4) return Math.floor(count / 3);
  if (mode === 5 || mode === 6) return Math.max(0, count - 2);
  return 0; // points / lines
}

// Infer units from the largest dimension (file units) and the real size (m) if given.
// glTF mandates meters; scans and app exports often use cm or mm.
export function guessUnits(maxDim, realSize) {
  if (!(maxDim > 0)) return { unit: '?', scale: 1, note: 'no size' };
  const UNITS = [['m', 1], ['cm', 0.01], ['mm', 0.001], ['inch', 0.0254], ['dm', 0.1]];
  if (realSize > 0) {
    const want = realSize / maxDim; // factor to multiply by
    let best = UNITS[0], err = Infinity;
    for (const u of UNITS) { const e = Math.abs(Math.log(want / u[1])); if (e < err) { err = e; best = u; } }
    // off by > 30% from every standard unit → not a unit error, just needs a free scale
    return err < Math.log(1.3)
      ? { unit: best[0], scale: best[1], note: `matches ${best[0]} (multiply by ${best[1]})` }
      : { unit: 'free', scale: want, note: `no standard unit matches — scale ${want.toPrecision(3)} from the real size` };
  }
  if (maxDim > 200) return { unit: 'mm?', scale: 0.001, note: `largest dimension ${maxDim.toFixed(0)} — probably mm if this is a handheld object` };
  if (maxDim > 20) return { unit: 'cm?', scale: 0.01, note: `largest dimension ${maxDim.toFixed(1)} — probably cm if this is a handheld object` };
  if (maxDim < 0.005) return { unit: 'km?/error', scale: 1, note: 'too small — check the export' };
  return { unit: 'm', scale: 1, note: 'plausible if the unit is meters' };
}

// { json, buffers?, images?, fileBytes? } → report
export function inspect({ json, buffers = [], images = [], fileBytes = 0 }, opts = {}) {
  const warn = [];
  const acc = json.accessors || [];
  // --- walk the scene: draws per mesh + world bbox
  const meshUses = new Array((json.meshes || []).length).fill(0);
  const bbMin = [Infinity, Infinity, Infinity], bbMax = [-Infinity, -Infinity, -Infinity];
  let bboxKnown = true;
  const sceneIdx = json.scene ?? 0;
  const roots = json.scenes?.[sceneIdx]?.nodes ?? (json.nodes || []).map((_, i) => i).filter((i) => !(json.nodes || []).some((n) => n.children?.includes(i)));
  const seen = new Set();
  const visit = (ni, parent) => {
    if (seen.has(ni)) return; // guard against cycles in broken files
    seen.add(ni);
    const n = json.nodes[ni], m = mul4(parent, nodeMatrix(n));
    if (n.mesh != null) {
      const inst = n.extensions?.EXT_mesh_gpu_instancing?.attributes;
      const copies = inst?.TRANSLATION != null ? acc[inst.TRANSLATION].count : 1;
      meshUses[n.mesh] += copies;
      for (const p of json.meshes[n.mesh].primitives) {
        const ai = p.attributes.POSITION;
        const mm = ai != null ? accessorMinMax(json, buffers, ai) : null;
        if (!mm) { bboxKnown = false; continue; }
        for (let c = 0; c < 8; c++) {
          const w = xform(m, [c & 1 ? mm.max[0] : mm.min[0], c & 2 ? mm.max[1] : mm.min[1], c & 4 ? mm.max[2] : mm.min[2]]);
          for (let k = 0; k < 3; k++) { bbMin[k] = Math.min(bbMin[k], w[k]); bbMax[k] = Math.max(bbMax[k], w[k]); }
        }
      }
    }
    for (const c of n.children || []) visit(c, m);
  };
  for (const r of roots) visit(r, I4());

  // --- mesh
  let triangles = 0, uniqueTriangles = 0, drawCalls = 0, vertices = 0, morphTargets = 0;
  let noUv = 0, vertexColors = 0, noNormals = 0;
  const meshes = (json.meshes || []).map((mesh, mi) => {
    let t = 0, v = 0;
    for (const p of mesh.primitives) {
      t += primTriangles(json, p);
      v += acc[p.attributes.POSITION]?.count ?? 0;
      if (p.attributes.TEXCOORD_0 == null) noUv++;
      if (p.attributes.COLOR_0 != null) vertexColors++;
      if (p.attributes.NORMAL == null) noNormals++;
      morphTargets += p.targets?.length ?? 0;
    }
    uniqueTriangles += t; vertices += v;
    triangles += t * meshUses[mi];
    drawCalls += mesh.primitives.length * (meshUses[mi] > 0 ? 1 : 0); // instancing draws once
    return { name: mesh.name || `mesh${mi}`, triangles: t, vertices: v, uses: meshUses[mi], primitives: mesh.primitives.length };
  });
  meshes.sort((a, b) => b.triangles * b.uses - a.triangles * a.uses);

  // --- texture
  const texImages = new Set();
  for (const t of json.textures || []) {
    const src = t.extensions?.KHR_texture_basisu?.source ?? t.extensions?.EXT_texture_webp?.source ?? t.source;
    if (src != null) texImages.add(src);
  }
  let textureMB = 0, maxTexture = 0;
  const textures = [...texImages].map((ii) => {
    const im = json.images[ii];
    let bytes = images[ii];
    if (!bytes && im.bufferView != null) {
      const bv = json.bufferViews[im.bufferView], buf = buffers[bv.buffer];
      if (buf) bytes = buf.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    }
    const sz = imageSize(bytes);
    if (!sz) { warn.push(`image ${im.name || ii}: cannot read size (${bytes ? 'unknown format' : 'missing file'})`); return { name: im.name || `image${ii}`, w: 0, h: 0 }; }
    // GPU memory estimate: RGBA8 + mipmaps ≈ ×4×1.33; KTX2 stays compressed on the GPU ≈ 1 byte/px
    const mb = (sz.w * sz.h * (sz.format === 'ktx2' ? 1 : 4) * 1.33) / 1048576;
    textureMB += mb; maxTexture = Math.max(maxTexture, sz.w, sz.h);
    return { name: im.name || im.uri || `image${ii}`, w: sz.w, h: sz.h, format: sz.format, fileKB: Math.round((bytes?.length ?? 0) / 1024), gpuMB: +mb.toFixed(1) };
  });
  textures.sort((a, b) => (b.gpuMB || 0) - (a.gpuMB || 0));

  // --- skins, animations
  const animations = (json.animations || []).map((a, i) => {
    let dur = 0;
    for (const s of a.samplers) { const mx = acc[s.input]?.max?.[0]; if (mx > dur) dur = mx; }
    return { name: a.name || `anim${i}`, channels: a.channels.length, seconds: +dur.toFixed(2) };
  });
  const skins = (json.skins || []).map((s, i) => ({ name: s.name || `skin${i}`, joints: s.joints.length }));

  // --- extension
  const extUsed = json.extensionsUsed || [], extRequired = json.extensionsRequired || [];
  const extensions = extUsed.map((e) => ({ name: e, required: extRequired.includes(e), note: EXT_NOTES[e] || '' }));

  // --- bbox, units
  const size = bbMin[0] === Infinity ? null : bbMax.map((v, k) => v - bbMin[k]);
  const maxDim = size ? Math.max(...size) : 0;
  const units = guessUnits(maxDim, opts.realSize);
  if (units.unit === 'free') warn.push('size matches no standard unit — check for extra geometry (scanned tabletop, turntable) or the real size you gave');
  if (!bboxKnown) warn.push('some meshes are compressed / lack min-max — bbox may be incomplete');
  if (noUv) warn.push(`${noUv} primitive(s) without UVs (TEXCOORD_0) — cannot take textures, only vertex colors / flat materials`);
  if (noNormals) warn.push(`${noNormals} primitive(s) without normals — Three.js will shade them flat; recompute with computeVertexNormals or while optimizing`);
  // a tall object exported Z-up lies along Z; flat objects (cake, plate: X ≈ Z) are not a sign
  if (size && size[2] > size[1] * 2.5 && size[2] > size[0] * 1.5) warn.push('Z is much longer than both Y and X — if the object stands upright it may have been exported Z-up (rotate −90° about X)');
  for (const e of extensions) if (e.required && /draco|basisu/.test(e.name)) warn.push(`${e.name}: ${e.note}`);
  const missingBuf = (json.buffers || []).filter((_, i) => !buffers[i]).length;
  if (missingBuf && !extUsed.some((e) => /meshopt|draco/.test(e))) warn.push(`${missingBuf} unreadable buffer(s) (.bin file missing or wrong path)`);

  const report = {
    generator: json.asset?.generator || '',
    fileBytes, fileMB: +(fileBytes / 1048576).toFixed(2),
    triangles, uniqueTriangles, vertices, drawCalls,
    materials: (json.materials || []).length,
    meshes, textures, maxTexture, textureMB: +textureMB.toFixed(1),
    skins, animations, morphTargets, vertexColors,
    bbox: size ? { min: bbMin.map((v) => +v.toFixed(4)), max: bbMax.map((v) => +v.toFixed(4)), size: size.map((v) => +v.toFixed(4)) } : null,
    units, extensions, warnings: warn,
  };
  if (opts.budget) report.budget = checkBudget(report, opts.budget, opts.share);
  return report;
}

// report + budget name (or object) + this model's share → [{ key, value, limit, level: 'ok'|'warn'|'over' }]
export function checkBudget(report, budget = 'laptop', share = 1) {
  const b = typeof budget === 'string' ? BUDGETS[budget] : budget;
  if (!b) throw new Error(`no budget "${budget}" (available: ${Object.keys(BUDGETS).join(', ')})`);
  const rows = [
    ['triangles', report.triangles, b.triangles * share],
    ['drawCalls', report.drawCalls, b.drawCalls * share],
    ['textureMB', report.textureMB, b.textureMB * share],
    ['fileMB', report.fileMB, b.fileMB * share],
    ['maxTexture', report.maxTexture, b.maxTexture], // texture edge is not divided by share
  ];
  return rows.map(([key, value, limit]) => ({
    key, value, limit: Math.round(limit * 100) / 100,
    level: value > limit * 1.5 ? 'over' : value > limit ? 'warn' : 'ok',
  }));
}

// ============================================================ human-readable output
export function formatReport(r) {
  const n = (x) => x.toLocaleString('en-US');
  const L = [];
  L.push(`File ${r.fileMB} MB${r.generator ? ` — exported by ${r.generator}` : ''}`);
  L.push(`Triangles ${n(r.triangles)} (unique ${n(r.uniqueTriangles)}), vertices ${n(r.vertices)}, draw calls ~${r.drawCalls}, materials ${r.materials}`);
  if (r.bbox) L.push(`Size (file units) X ${r.bbox.size[0]} × Y ${r.bbox.size[1]} (height in glTF) × Z ${r.bbox.size[2]} — units: ${r.units.note}`);
  if (r.textures.length) {
    L.push(`Textures: ${r.textures.length} images, largest ${r.maxTexture}px, ~${r.textureMB} MB GPU memory:`);
    for (const t of r.textures.slice(0, 8)) L.push(`  ${t.w}×${t.h} ${t.format || '?'} ${t.fileKB ?? '?'} KB → ${t.gpuMB ?? '?'} MB GPU  ${t.name}`);
  }
  L.push('Heaviest meshes:');
  for (const m of r.meshes.slice(0, 6)) L.push(`  ${n(m.triangles)} triangles ×${m.uses}  ${m.name}`);
  if (r.skins.length) L.push(`Skins: ${r.skins.map((s) => `${s.name} (${s.joints} joints)`).join(', ')}`);
  if (r.animations.length) L.push(`Animations: ${r.animations.map((a) => `${a.name} ${a.seconds}s`).join(', ')}`);
  if (r.morphTargets) L.push(`Morph target: ${r.morphTargets}`);
  for (const e of r.extensions) L.push(`Extension ${e.name}${e.required ? ' (required)' : ''}${e.note ? ` — ${e.note}` : ''}`);
  if (r.budget) {
    L.push('Budget:');
    for (const b of r.budget) L.push(`  ${b.level === 'ok' ? 'ok  ' : b.level === 'warn' ? 'WARN' : 'OVER'} ${b.key} ${b.value} / ${b.limit}`);
  }
  for (const w of r.warnings) L.push(`! ${w}`);
  return L.join('\n');
}

// ============================================================ CLI
const isMain = typeof process !== 'undefined' && process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const file = args.find((a, i) => !a.startsWith('--') && !['--budget', '--share', '--real-size'].includes(args[i - 1]));
  if (!file) { console.error('usage: node glb-inspect.mjs model.glb [--budget laptop|desktop|mobile] [--share 0.4] [--real-size 0.33] [--json]'); process.exit(2); }
  const r = await inspectFile(file, { budget: get('--budget', 'laptop'), share: +get('--share', 1), realSize: +get('--real-size', 0) || undefined });
  console.log(args.includes('--json') ? JSON.stringify(r, null, 2) : formatReport(r));
  process.exit(r.budget?.some((b) => b.level === 'over') ? 1 : 0);
}
