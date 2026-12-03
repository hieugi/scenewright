// Loads ground chunks around the camera, in stages within a time budget, reusing a chunk pool (no new allocation on long runs):
// each chunk has a static mesh (ground + props), pines (3 detail levels: near / mid / far card, chosen per tree in the shader), ferns, grass, flowers.
// A 1024² light atlas covers 512 m as a "wrap-around" (coordinates mod 512). Round 2: the atlas has 8 preallocated mip levels (texStorage), each new chunk
// copies the 8 mip levels of ONLY that chunk (128² → 1², computed on the CPU) into place ⇒ no more 1024² generateMipmap on every chunk load (the
// hitch source in round 1). Sun shafts and broadleaf trees are shared pools (1 draw call per kind).
import * as THREE from 'three';
import { CHUNK, SUN_DIR } from './flight.js';
import { chunkContentGen, ATLAS_RES, GRID } from './placement.js';
import { oakGeometry, broadGeometry, farTreeGeometry, bushGeometry, propTemplates, fernGeometry, grassGeometry, flowerGeometry, shaftGeometry, OAK_GEO } from './geom.js';
import { groundMaterial, treeMaterial, farTreeMaterial, fernMaterial, grassMaterial, flowerMaterial, shaftMaterial } from './shaders.js';
import { fernTexture, grassTexture, flowerTexture, foliageTexture, farTreeTexture } from './textures.js';
import { hashI, mulberry32 } from './core.js';

const ATLAS_PX = 1024, ATLAS_M = 512, SLOTS_PER_SIDE = ATLAS_M / CHUNK;
const CAP = { trees: 260, broad: 160, bushes: 2600, ferns: 1500, grass: 6500, flowers: 1600, verts: 22000, idx: 100000 };
const FLOWER_COLS = [[0.95, 0.95, 0.9], [1.0, 0.82, 0.2], [0.62, 0.48, 0.95], [0.98, 0.52, 0.66], [1.0, 0.55, 0.18]];

export class World {
  constructor(G) {
    this.G = G; const { scene, U } = G; this.F = G.F;
    this.loadR = G.QQ.loadR; this.q = G.QQ.veg;
    this.root = new THREE.Group(); scene.add(this.root);
    // light atlas
    // 8 mip levels (1024 … 8): level k of a chunk is (128 >> k)², level 7 = 1 texel per chunk ⇒ every level can be copied per chunk, no mixing with neighbor chunks
    const mips = [];
    for (let k = 0, w = ATLAS_PX; k < 8; k++, w >>= 1) { const d = new Uint8Array(w * w * 4); for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 3] = 255; } mips.push({ data: d, width: w, height: w }); }
    const at = new THREE.DataTexture(mips[0].data, ATLAS_PX, ATLAS_PX, THREE.RGBAFormat, THREE.UnsignedByteType);
    at.mipmaps = mips; at.generateMipmaps = false;
    at.wrapS = at.wrapT = THREE.RepeatWrapping; at.magFilter = THREE.LinearFilter; at.minFilter = THREE.LinearMipmapLinearFilter;
    at.colorSpace = THREE.NoColorSpace; at.needsUpdate = true;
    this.atlas = at; U.uAtlas.value = at;
    this.tileMips = []; for (let k = 0, w = ATLAS_RES; k < 8; k++, w >>= 1) this.tileMips.push(new THREE.DataTexture(new Uint8Array(w * w * 4), w, w, THREE.RGBAFormat, THREE.UnsignedByteType));
    this.tilePos = new THREE.Vector2();
    // shared geometry and materials
    this.geo = { tree: oakGeometry(0), treeMid: oakGeometry(1), far: farTreeGeometry(), broad: broadGeometry(), bush: bushGeometry(), fern: fernGeometry(), grass: grassGeometry(), flower: flowerGeometry(), shaft: shaftGeometry() };
    this.props = propTemplates();
    this.tex = { fern: fernTexture(), grass: grassTexture(), flower: flowerTexture(), foliage: foliageTexture(), far: farTreeTexture() };
    this.mat = { ground: groundMaterial(U), tree: treeMaterial(U, this.tex.foliage, 'near'), treeMid: treeMaterial(U, this.tex.foliage, 'mid'), broad: treeMaterial(U, this.tex.foliage, 'broad'), bush: treeMaterial(U, this.tex.foliage, 'bush'), far: farTreeMaterial(U, this.tex.far),
      fern: fernMaterial(U, this.tex.fern), grass: grassMaterial(U, this.tex.grass), flower: flowerMaterial(U, this.tex.flower), shaft: shaftMaterial(U) };
    if (G.QQ.a2c) for (const k of ['fern', 'grass', 'flower']) this.mat[k].alphaToCoverage = true;
    this.slots = []; this.free = []; this.live = new Map(); this.queue = []; this.gen = null; this.genKey = null;
    this.treeCache = new Map();
    this.origin = [0, 0];
    this.stats = { generated: 0, released: 0, genMs: 0, maxGenMs: 0, maxSliceMs: 0 };
    // shared pools: broad-crowned trees, sun shafts
    this.broad = new THREE.InstancedMesh(this.geo.broad, this.mat.broad, CAP.broad); this.broad.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP.broad * 3), 3); this.broad.count = 0; this.broad.frustumCulled = false;
    this.shafts = new THREE.InstancedMesh(this.geo.shaft, this.mat.shaft, 480); this.shafts.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(480 * 3), 3); this.shafts.count = 0; this.shafts.frustumCulled = false; this.shafts.renderOrder = 5;
    this.root.add(this.broad, this.shafts);
    this.poolDirty = true;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._e = new THREE.Euler(); this._c = new THREE.Color();
  }

  _newSlot() {
    const s = { group: new THREE.Group() };
    const g = new THREE.BufferGeometry();
    const A = (n, k) => { const a = new THREE.BufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', A(CAP.verts, 3)); g.setAttribute('normal', A(CAP.verts, 3)); g.setAttribute('color', A(CAP.verts, 3));
    g.setAttribute('aMat', A(CAP.verts, 2)); g.setAttribute('aAO', A(CAP.verts, 1)); g.setAttribute('uv', A(CAP.verts, 2));
    const ix = new THREE.BufferAttribute(new Uint32Array(CAP.idx), 1); ix.setUsage(THREE.DynamicDrawUsage); g.setIndex(ix);
    s.static = new THREE.Mesh(g, this.mat.ground);
    const inst = (geo, mat, cap) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.count = 0; return m; };
    s.trees = inst(this.geo.tree, this.mat.tree, CAP.trees); s.treesMid = inst(this.geo.treeMid, this.mat.treeMid, CAP.trees); s.treesFar = inst(this.geo.far, this.mat.far, CAP.trees);
    s.bushes = inst(this.geo.bush, this.mat.bush, CAP.bushes);
    s.ferns = inst(this.geo.fern, this.mat.fern, CAP.ferns); s.grass = inst(this.geo.grass, this.mat.grass, CAP.grass); s.flowers = inst(this.geo.flower, this.mat.flower, CAP.flowers);
    s.group.add(s.static, s.trees, s.treesMid, s.treesFar, s.bushes, s.ferns, s.grass, s.flowers);
    this.root.add(s.group);
    this.slots.push(s);
    return s;
  }

  // ---------- fill a slot with chunk content
  _fill(s, C) {
    this._t0 = performance.now();
    const x0 = C.x0, z0 = C.z0, M = this._m, q = this._q, S = this._s, P = this._p;
    s.key = C.cx + ',' + C.cz; s.cx = C.cx; s.cz = C.cz; s.x0 = x0; s.z0 = z0; s.C = C;
    // static mesh
    const g = s.static.geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array, col = g.attributes.color.array, am = g.attributes.aMat.array, ao = g.attributes.aAO.array, uv = g.attributes.uv.array, ix = g.index.array;
    const gd = C.ground, G = gd.G; let nv = G * G, ni = 0;
    pos.set(gd.pos); nor.set(gd.nor); col.set(gd.col); // (33² or 65² grid)
    for (let v = 0; v < nv; v++) { am[v * 2] = 0; am[v * 2 + 1] = 0; ao[v] = 1; uv[v * 2] = 0; uv[v * 2 + 1] = 0; }
    for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) { const a = j * G + i; ix[ni++] = a; ix[ni++] = a + G; ix[ni++] = a + 1; ix[ni++] = a + 1; ix[ni++] = a + G; ix[ni++] = a + G + 1; }
    let dropped = 0;
    for (const p of C.props) {
      const vars = this.props[p.kind]; const tpl = vars[Math.floor(p.tint * vars.length) % vars.length];
      const n = tpl.p.length / 3; if (nv + n > CAP.verts || ni + tpl.i.length > CAP.idx) { dropped++; continue; }
      if (p.kind === 'log') S.set(p.len, p.r, p.r); else if (p.kind === 'rock') S.set(p.r, p.h * 2, p.r * (0.8 + 0.4 * p.tint)); else if (p.kind === 'bush') S.set(p.r, p.h / 0.8, p.r); else if (p.kind === 'sapling' || p.kind === 'shrub') S.set(p.h * 0.9, p.h, p.h * 0.9); else S.set(p.r, p.h, p.r);
      this._e.set(0, p.rot, p.kind === 'log' ? p.pitch : 0, 'YZX'); q.setFromEuler(this._e);
      P.set(p.x - x0, p.y, p.z - z0); M.compose(P, q, S);
      const e = M.elements, sx = 1 / S.x, sy = 1 / S.y, sz = 1 / S.z;
      const tint = 0.85 + 0.3 * p.tint;
      for (let k = 0; k < n; k++) {
        const x = tpl.p[k * 3], y = tpl.p[k * 3 + 1], z = tpl.p[k * 3 + 2], o = (nv + k) * 3;
        pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        // normals: inverse transpose of the scale part (S⁻¹), then rotate
        const nx = tpl.n[k * 3] * sx, ny = tpl.n[k * 3 + 1] * sy, nz = tpl.n[k * 3 + 2] * sz;
        let wx = (e[0] * nx + e[4] * ny + e[8] * nz) * sx, wy = (e[1] * nx + e[5] * ny + e[9] * nz) * sy, wz = (e[2] * nx + e[6] * ny + e[10] * nz) * sz;
        const L = Math.hypot(wx, wy, wz) || 1; nor[o] = wx / L; nor[o + 1] = wy / L; nor[o + 2] = wz / L;
        const wet = p.wet ? 0.7 : 1;
        col[o] = tpl.c[k * 3] * tint * wet; col[o + 1] = tpl.c[k * 3 + 1] * tint * wet; col[o + 2] = tpl.c[k * 3 + 2] * (0.9 + 0.2 * p.tint) * wet;
        am[(nv + k) * 2] = tpl.m[k * 2]; am[(nv + k) * 2 + 1] = tpl.m[k * 2 + 1]; ao[nv + k] = tpl.ao[k]; uv[(nv + k) * 2] = tpl.uv[k * 2]; uv[(nv + k) * 2 + 1] = tpl.uv[k * 2 + 1];
      }
      for (const t of tpl.i) ix[ni++] = nv + t;
      nv += n;
    }
    s.dropped = dropped;
    for (const k of ['position', 'normal', 'color', 'aMat', 'aAO', 'uv']) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, nv * a.itemSize); a.needsUpdate = true; }
    g.index.clearUpdateRanges(); g.index.addUpdateRange(0, ni); g.index.needsUpdate = true;
    g.setDrawRange(0, ni);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(CHUNK / 2, (gd.yMin + gd.yMax) / 2, CHUNK / 2), CHUNK * 0.75 + (gd.yMax - gd.yMin));
    this.stats.staticMs = Math.max(this.stats.staticMs || 0, performance.now() - this._t0);
    // pines: keep matrix + color of every tree; the far card takes the whole chunk, near / mid take subsets by distance (_partition)
    let n = 0;
    const nT = C.trees.length; if (!s.treeM || s.treeM.length < nT * 16) { s.treeM = new Float32Array(Math.max(nT, 64) * 16); s.treeC = new Float32Array(Math.max(nT, 64) * 3); s.treeXZ = new Float64Array(Math.max(nT, 64) * 2); }
    for (const t of C.trees) {
      if (t.kind !== 'oak' || n >= CAP.trees) continue;
      // crown scales with crown radius, height with tree height, trunk with trunk radius (trunk / crown ratio into instanceColor.g);
      // fork height (canonical frame, at 22 m scale) into the fractional part of instanceColor.b
      const cs = t.crownR / OAK_GEO.crownR, sy = t.h / OAK_GEO.h;
      this._e.set(t.lean, t.rot, 0, 'YXZ'); q.setFromEuler(this._e); P.set(t.x - x0, t.y, t.z - z0); S.set(cs, sy, cs);
      M.compose(P, q, S); M.toArray(s.treeM, n * 16); s.treesFar.setMatrixAt(n, M);
      this._c.setRGB(t.tint, (t.r / OAK_GEO.r) / cs, t.variant + Math.min(0.999, (t.fork / sy) / OAK_GEO.h)); this._c.toArray(s.treeC, n * 3); s.treesFar.setColorAt(n, this._c);
      s.treeXZ[n * 2] = t.x; s.treeXZ[n * 2 + 1] = t.z; n++;
    }
    s.nTree = n; s.partAt = null; s.trees.count = 0; s.treesMid.count = 0;
    { const m = s.treesFar; m.count = n; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true; m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, n * 3); m.instanceColor.needsUpdate = true; m.computeBoundingSphere(); }
    // ferns, grass, flowers
    const fillSmall = (m, list, cap, fn) => {
      // over capacity ⇒ thin evenly (do not cut the tail of the list: it is in grid order ⇒ cutting the tail drops a whole strip)
      const step = list.length > cap ? list.length / cap : 1; let k = 0;
      for (let f = 0; f < list.length && k < cap; f += step) { fn(list[Math.floor(f)]); m.setMatrixAt(k, M); m.setColorAt(k, this._c); k++; }
      m.count = k; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, k * 16); m.instanceMatrix.needsUpdate = true;
      m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, k * 3); m.instanceColor.needsUpdate = true;
      if (k) m.computeBoundingSphere();
      if (m.boundingSphere) m.boundingSphere.radius += 1.5;
    };
    fillSmall(s.bushes, C.bushes, CAP.bushes, (f) => { this._e.set(0, f.rot, 0); q.setFromEuler(this._e); P.set(f.x - x0, f.y, f.z - z0); S.set(f.s, f.h, f.s); M.compose(P, q, S); this._c.setRGB(f.tint, 1, 0); });
    fillSmall(s.ferns, C.ferns, CAP.ferns, (f) => { this._e.set(0, f.rot, 0); q.setFromEuler(this._e); P.set(f.x - x0, f.y, f.z - z0); S.set(f.s, f.s * (0.85 + 0.3 * f.ph), f.s); M.compose(P, q, S); this._c.setRGB(f.dry, f.ph, 0); });
    fillSmall(s.grass, C.grass, CAP.grass, (f) => { this._e.set(0, f.rot, 0); q.setFromEuler(this._e); P.set(f.x - x0, f.y, f.z - z0); const hs = f.s * (1 + 0.3 * f.meadow); S.set(f.s, hs, f.s); M.compose(P, q, S); this._c.setRGB(f.tint, f.ph, f.meadow); });
    fillSmall(s.flowers, C.flowers, CAP.flowers, (f) => { this._e.set(0, f.rot, 0); q.setFromEuler(this._e); P.set(f.x - x0, f.y, f.z - z0); S.set(f.s, f.s * (0.7 + 0.6 * f.stage), f.s); M.compose(P, q, S); const c = FLOWER_COLS[f.col]; const v = 0.9 + 0.2 * f.ph; this._c.setRGB(c[0] * v, c[1] * v, c[2] * v); });
    // chunk sun shafts: bright ground points under dense canopy, extended up toward the sun
    s.shafts = []; const r = mulberry32(hashI(81, C.cx, C.cz, this.F.seed)), A = ATLAS_RES;
    for (let k = 0; k < 40 && s.shafts.length < 14; k++) {
      const i = Math.floor(r() * A), j = Math.floor(r() * A), o = (j * A + i) * 4, sun = C.atlas[o] / 255, cov = C.atlas[o + 1] / 255;
      const w = 1.5 + 4.5 * r() * r(), it = 0.5 + 0.5 * r();
      if (sun < 0.75 || cov < 0.35) continue;
      s.shafts.push({ x: x0 + (i + 0.5) * CHUNK / A, z: z0 + (j + 0.5) * CHUNK / A, y: C.ground.pos[(Math.round(j / (A - 1) * (C.ground.G - 1)) * C.ground.G + Math.round(i / (A - 1) * (C.ground.G - 1))) * 3 + 1], w, it });
    }
    s.broad = C.trees.filter((t) => t.kind === 'broad');
    // atlas: chunk (cx, cz) sits at (cx mod 8, cz mod 8); copy the 8 mip levels of this chunk only (mips computed on the CPU, 2×2 average)
    const sx = ((C.cx % SLOTS_PER_SIDE) + SLOTS_PER_SIDE) % SLOTS_PER_SIDE, sz = ((C.cz % SLOTS_PER_SIDE) + SLOTS_PER_SIDE) % SLOTS_PER_SIDE;
    const ta = performance.now();
    let src = C.atlas;
    for (let k = 0, w = ATLAS_RES; k < 8; k++, w >>= 1) {
      const tm = this.tileMips[k];
      if (k === 0) tm.image.data = src;
      else { const d = tm.image.data, sw = w * 2; for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 4; c++) { const o = ((j * 2) * sw + i * 2) * 4 + c; d[(j * w + i) * 4 + c] = (src[o] + src[o + 4] + src[o + sw * 4] + src[o + sw * 4 + 4] + 2) >> 2; } src = d; }
      this.tilePos.set((sx * ATLAS_RES) >> k, (sz * ATLAS_RES) >> k);
      this.G.renderer.copyTextureToTexture(tm, this.atlas, null, this.tilePos, k);
    }
    const atDt = performance.now() - ta, st = this.stats; // the first copy includes uploading the 1024² atlas to the GPU ⇒ tracked separately
    if (!st.atlasN) st.atlasFirstMs = atDt; else { st.atlasMs = Math.max(st.atlasMs || 0, atDt); st.atlasSum = (st.atlasSum || 0) + atDt; }
    st.atlasN = (st.atlasN || 0) + 1;
    s.group.position.set(x0 - this.origin[0], 0, z0 - this.origin[1]);
    s.group.visible = true;
    this.poolDirty = true;
  }

  _release(s) { s.group.visible = false; this.live.delete(s.key); s.key = null; s.C = null; this.free.push(s); this.poolDirty = true; this.stats.released++; }

  rebase(ox, oz) {
    this.origin[0] = ox; this.origin[1] = oz;
    for (const s of this.slots) if (s.key) s.group.position.set(s.x0 - ox, 0, s.z0 - oz);
    this.poolDirty = true;
  }

  _rectDist(cx, cz, x, z) { const x0 = cx * CHUNK, z0 = cz * CHUNK; const dx = Math.max(x0 - x, 0, x - x0 - CHUNK), dz = Math.max(z0 - z, 0, z - z0 - CHUNK); return Math.hypot(dx, dz); }

  // stream: cam = world [x, y, z], fwd = [fx, fz]; sync = run to completion (for __renderAt)
  update(cam, fwd, budgetMs, sync) {
    const fx = cam[0] + fwd[0] * 25, fz = cam[2] + fwd[1] * 25, R = this.loadR;
    // drop far chunks (30 m hysteresis to avoid constant load/unload)
    for (const s of this.slots) if (s.key && this._rectDist(s.cx, s.cz, fx, fz) > R + 30) this._release(s);
    // list of chunks to load
    const ccx = Math.floor(fx / CHUNK), ccz = Math.floor(fz / CHUNK), n = Math.ceil(R / CHUNK) + 1, want = [];
    for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) {
      const cx = ccx + i, cz = ccz + k, d = this._rectDist(cx, cz, fx, fz);
      if (d > R) continue; const key = cx + ',' + cz; if (this.live.has(key)) continue;
      want.push({ cx, cz, key, d: this._rectDist(cx, cz, cam[0], cam[2]) });
    }
    want.sort((a, b) => a.d - b.d);
    if (this.genKey && !want.find((w) => w.key === this.genKey)) { this.gen = null; this.genKey = null; }
    const t0 = performance.now();
    while (want.length || this.gen) {
      if (!this.gen) { const w = want.shift(); this.gen = chunkContentGen(this.F, w.cx, w.cz, this.treeCache, this.q); this.genKey = w.key; this.genT = 0; }
      else { const i = want.findIndex((w) => w.key === this.genKey); if (i >= 0) want.splice(i, 1); }
      const ts = performance.now();
      const r = this.gen.next();
      const sl = performance.now() - ts; this.genT += sl; if (!sync && sl > this.stats.maxSliceMs) { this.stats.maxSliceMs = sl; this.stats.maxSliceAt = r.done ? 'final' : r.value; }
      if (r.done) {
        const s = this.free.pop() || this._newSlot();
        const tf = performance.now(); this._fill(s, r.value); const fl = performance.now() - tf; this.genT += fl; if (!sync && fl > this.stats.maxSliceMs) { this.stats.maxSliceMs = fl; this.stats.maxSliceAt = 'fill'; }
        this.live.set(this.genKey, s); this.stats.generated++; this.stats.genMs = this.genT; this.stats.maxGenMs = Math.max(this.stats.maxGenMs, this.genT);
        this.gen = null; this.genKey = null;
      }
      if (!sync && performance.now() - t0 > budgetMs) break;
    }
    if (this.poolDirty) this._refillPools();
    this.pending = want.length + (this.gen ? 1 : 0);
  }

  _refillPools() {
    this.poolDirty = false;
    const M = this._m, q = this._q, S = this._s, P = this._p, ox = this.origin[0], oz = this.origin[1];
    let nb = 0, ns = 0;
    const up = new THREE.Vector3(...SUN_DIR);
    for (const s of this.slots) {
      if (!s.key) continue;
      for (const t of s.broad) { if (nb >= CAP.broad) break; this._e.set(0, t.rot, 0); q.setFromEuler(this._e); P.set(t.x - ox, t.y, t.z - oz); S.set(t.sc, t.sc * (t.hs || 1), t.sc); M.compose(P, q, S); this.broad.setMatrixAt(nb, M); this._c.setRGB(t.tint, 1, t.tint); this.broad.setColorAt(nb, this._c); nb++; }
      for (const h of s.shafts) { if (ns >= 480) break; q.identity(); P.set(h.x - ox, h.y + 0.2, h.z - oz); S.set(h.w, 75, 1); M.compose(P, q, S); this.shafts.setMatrixAt(ns, M); this._c.setRGB(h.it, 0, 0); this.shafts.setColorAt(ns, this._c); ns++; }
    }
    for (const [m, n] of [[this.broad, nb], [this.shafts, ns]]) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  // visibility by distance: grass, ferns, flowers only nearby (the shader already shrinks them before the threshold ⇒ no popping). Trees: each tree picks
  // its level in the shader by root distance (near < 45 m, mid 45–104 m, far card > 94 m, with overlap bands to fade out / in); here we only disable
  // a chunk's whole mesh when no tree in it belongs to that level (fewer draw calls)
  cull(cam) {
    for (const s of this.slots) {
      if (!s.key) continue;
      const d = this._rectDist(s.cx, s.cz, cam[0], cam[2]), dMax = this._farDist(s.cx, s.cz, cam[0], cam[2]), n = s.nTree > 0;
      if (n && d < 108 && dMax > 41 && (!s.partAt || Math.hypot(s.partAt[0] - cam[0], s.partAt[1] - cam[2]) > 2)) this._partition(s, cam);
      s.bushes.visible = d < 44 && s.bushes.count > 0; s.ferns.visible = d < 52 && s.ferns.count > 0; s.grass.visible = d < 46 && s.grass.count > 0; s.flowers.visible = d < 78 && s.flowers.count > 0;
      s.trees.visible = n && d < 46 && s.trees.count > 0; s.treesMid.visible = n && dMax > 44 && d < 105 && s.treesMid.count > 0; s.treesFar.visible = n && dMax > 93;
      if (d >= 108 || dMax <= 41) s.partAt = null;
    }
  }
  // split near / mid per tree (4 m margin on each side of the shader threshold ⇒ valid until the camera moves another 2 m).
  // Without this, trees already "collapsed" at another level still cost vertices and are counted as triangles.
  _partition(s, cam) {
    const near = s.trees, mid = s.treesMid, M = s.treeM, Cc = s.treeC; let a = 0, b = 0;
    for (let i = 0; i < s.nTree; i++) {
      const d = Math.hypot(s.treeXZ[i * 2] - cam[0], s.treeXZ[i * 2 + 1] - cam[2]);
      if (d < 49) { near.instanceMatrix.array.set(M.subarray(i * 16, i * 16 + 16), a * 16); near.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), a * 3); a++; }
      if (d > 41 && d < 108) { mid.instanceMatrix.array.set(M.subarray(i * 16, i * 16 + 16), b * 16); mid.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), b * 3); b++; }
    }
    for (const [m, k] of [[near, a], [mid, b]]) { m.count = k; if (!k) continue; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, k * 16); m.instanceMatrix.needsUpdate = true; m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, k * 3); m.instanceColor.needsUpdate = true; m.boundingSphere = s.treesFar.boundingSphere; }
    s.partAt = [cam[0], cam[2]];
  }
  _farDist(cx, cz, x, z) { const x0 = cx * CHUNK, z0 = cz * CHUNK; return Math.hypot(Math.max(Math.abs(x - x0), Math.abs(x - x0 - CHUNK)), Math.max(Math.abs(z - z0), Math.abs(z - z0 - CHUNK))); }

  // tree trunks near a point (for ladybug / camera clearance checks)
  nearestTrunk(x, z) {
    let best = 1e9, who = null;
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      const s = this.live.get((cx + i) + ',' + (cz + k)); if (!s || !s.C) continue;
      for (const t of s.C.trees) { const d = Math.hypot(t.x - x, t.z - z) - t.r; if (d < best) { best = d; who = t; } }
    }
    return { d: best, t: who };
  }
  liveCount() { return this.live.size; }

}
