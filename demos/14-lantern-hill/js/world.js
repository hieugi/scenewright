// Lantern Hill: the world module (contract SCENE-BRIEF.md §3b). Builds the island ground, the houses and church, the
// plants, and exposes ctx.world (occluders for the follow camera, window counts). Every set piece uses ctx.paint.make.
// Round 2 look: flat naive gouache (Soyuzmultfilm 1969): flat fills with dry-brush, crayon hatching and scratched dots
// inside them, drawn into code-made canvas textures (no images); muted warm palette via mute().
import * as THREE from 'three';
import { mulberry32, hashSeed } from './layout.js';
import { createGround } from './ground.js';
import { createHouses } from './houses.js';
import { createPlants } from './plants.js';
import { createFish } from './fish.js';

// ---- small shared kit (passed to the part builders; avoids circular imports) --------------------
const lin = (hex) => new THREE.Color(hex);           // THREE.Color stores linear values
// Round 2 palette rule: image 1's hues ~18 % less saturated and a little warmer (Soyuzmultfilm 1969 gouache).
const _hsl = {};
function mute(hex, sat = 0.82) {
  const c = new THREE.Color(hex);
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  let h = _hsl.h; const warm = 0.08, d = ((warm - h + 1.5) % 1) - 0.5;   // nudge the hue toward ochre
  h = (h + d * 0.06 + 1) % 1;
  c.setHSL(h, _hsl.s * sat, _hsl.l * 0.97, THREE.SRGBColorSpace);
  return c.multiply(new THREE.Color().setRGB(1.02, 1.0, 0.93, THREE.SRGBColorSpace));
}

function hash2(ix, iz, s) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise 0..1, smooth. */
function vnoise(x, z, s = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, s), b = hash2(ix + 1, iz, s), c = hash2(ix, iz + 1, s), d = hash2(ix + 1, iz + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
const fbm2 = (x, z, s = 0) => 0.55 * vnoise(x, z, s) + 0.3 * vnoise(x * 2.1, z * 2.1, s + 7) + 0.15 * vnoise(x * 4.3, z * 4.3, s + 13);

// Atlas regions in UV space (v up). One painted texture serves walls, roofs, trim, wood and foliage so a house is one
// draw call and the trees share it.
const REG = {
  wall: [0.0, 0.5, 0.5, 1.0],
  roof: [0.5, 0.5, 1.0, 1.0],
  white: [0.0, 0.25, 0.25, 0.5],
  wood: [0.25, 0.25, 0.5, 0.5],
  foliage: [0.5, 0.0, 1.0, 0.5],
  stroke: [0.0, 0.0, 0.5, 0.25],
};
const inset = (r, k = 0.012) => [r[0] + k, r[1] + k, r[2] - k, r[3] - k];
const WHITE_UV = [0.125, 0.375];

/** Merges many small geometries into one non-indexed BufferGeometry with position, normal, uv and color. */
class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  /**
   * geo: any BufferGeometry; m: Matrix4 (or null); color: THREE.Color | (x, y, z) => THREE.Color (local coords);
   * uv: region [u0, v0, u1, v1] (geometry uv 0..1 mapped into it), a point [u, v], or (u, v, x, y, z) => [u, v].
   */
  add(geo, m, color, uv = WHITE_UV) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    const v = new THREE.Vector3(), nv = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      const lx = P.getX(i), ly = P.getY(i), lz = P.getZ(i);
      v.set(lx, ly, lz); if (m) v.applyMatrix4(m);
      nv.set(N.getX(i), N.getY(i), N.getZ(i)); if (nm) nv.applyMatrix3(nm).normalize();
      this.p.push(v.x, v.y, v.z); this.n.push(nv.x, nv.y, nv.z);
      const col = typeof color === 'function' ? color(lx, ly, lz) : color;
      this.c.push(col.r, col.g, col.b);
      const gu = U ? U.getX(i) : 0.5, gv = U ? U.getY(i) : 0.5;
      if (typeof uv === 'function') { const r = uv(gu, gv, lx, ly, lz); this.uv.push(r[0], r[1]); }
      else if (uv.length === 4) this.uv.push(uv[0] + (uv[2] - uv[0]) * gu, uv[1] + (uv[3] - uv[1]) * gv);
      else this.uv.push(uv[0], uv[1]);
    }
    if (g !== geo) g.dispose();
    return this;
  }
  get count() { return this.p.length / 3; }
  build({ alpha = false } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (alpha) {   // RGBA: per-vertex alpha lets one merged mesh fade one house (occluder fade)
      const n = this.c.length / 3, a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { a[i * 4] = this.c[i * 3]; a[i * 4 + 1] = this.c[i * 3 + 1]; a[i * 4 + 2] = this.c[i * 3 + 2]; a[i * 4 + 3] = 1; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 4));
    } else g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Planar polygon list → non-indexed geometry with flat normals. faces: [[p0, p1, p2, p3?], uvs?] with p = [x, y, z]. */
function polyGeo(faces) {
  const pos = [], uv = [];
  for (const f of faces) {
    const pts = f.pts, uvs = f.uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let k = 1; k < pts.length - 1; k++) {
      for (const idx of [0, k, k + 1]) { pos.push(...pts[idx]); uv.push(...uvs[idx]); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Hexahedron from 8 corners: bottom b0..b3 and top t0..t3, counter-clockwise seen from above (-x-z, +x-z, +x+z, -x+z). */
function hexa(b, t, { bottom = false } = {}) {
  const faces = [
    { pts: [b[3], b[2], t[2], t[3]] },   // +z (front)
    { pts: [b[1], b[0], t[0], t[1]] },   // -z (back)
    { pts: [b[2], b[1], t[1], t[2]] },   // +x
    { pts: [b[0], b[3], t[3], t[0]] },   // -x
    { pts: [t[3], t[2], t[1], t[0]] },   // top
  ];
  if (bottom) faces.push({ pts: [b[0], b[1], b[2], b[3]] });
  return polyGeo(faces);
}

// ---- code-drawn textures ---------------------------------------------------------------------------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function toTex(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const rgba = (r, g, b, a) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// ---- gouache brush marks (round 2: Soyuzmultfilm 1969 look) -----------------------------------------------
// Flat opaque fills; texture INSIDE the fill only: dry-brush streaks, crayon hatching, scratched dots. No gradients.
function dryBrush(g, R, x, y, w, h, n, dark, light, len = [40, 140], width = [3, 9], dir = 0) {
  for (let i = 0; i < n; i++) {
    const L = len[0] + R() * (len[1] - len[0]), bw = width[0] + R() * (width[1] - width[0]);
    let px = x + R() * w, py = y + R() * h;
    const ang = dir + (R() - 0.5) * 0.25, dx = Math.cos(ang), dy = Math.sin(ang);
    const c = R() < 0.55 ? dark : light, a0 = 0.18 + R() * 0.22;
    // a dry brush skips: bristle lines broken into dashes
    for (let b = 0; b < 4; b++) {
      const off = (b / 3 - 0.5) * bw;
      let t = 0;
      while (t < L) {
        const seg = 4 + R() * 16, gap = R() < 0.35 ? 2 + R() * 7 : 0;
        g.strokeStyle = rgba(c[0], c[1], c[2], a0 * (0.6 + R() * 0.6)); g.lineWidth = 0.8 + R() * 1.4;
        g.beginPath(); g.moveTo(px + dx * t - dy * off, py + dy * t + dx * off);
        g.lineTo(px + dx * (t + seg) - dy * off, py + dy * (t + seg) + dx * off); g.stroke();
        t += seg + gap;
      }
    }
  }
}
function hatch(g, R, x, y, w, h, n, col, a = 0.35, sizeR = [14, 34]) {
  for (let i = 0; i < n; i++) {
    const cx = x + R() * w, cy = y + R() * h, size = sizeR[0] + R() * (sizeR[1] - sizeR[0]), ang = 0.7 + (R() - 0.5) * 0.4;
    const lines = 4 + Math.floor(R() * 6), dx = Math.cos(ang), dy = -Math.sin(ang);
    g.strokeStyle = rgba(col[0], col[1], col[2], a); g.lineWidth = 1 + R() * 0.8;
    for (let k = 0; k < lines; k++) {
      const o = (k - lines / 2) * (size / lines) * 0.9, l = size * (0.5 + R() * 0.5);
      const sx = cx - dy * o, sy = cy + dx * o;
      g.beginPath(); g.moveTo(sx - dx * l / 2, sy - dy * l / 2); g.lineTo(sx + dx * l / 2 + (R() - 0.5) * 2, sy + dy * l / 2); g.stroke();
    }
  }
}
function scratches(g, R, x, y, w, h, n, col, a = 0.5, r = [0.8, 2.2]) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rgba(col[0], col[1], col[2], a * (0.5 + R() * 0.5));
    g.beginPath(); g.arc(x + R() * w, y + R() * h, r[0] + R() * (r[1] - r[0]), 0, Math.PI * 2); g.fill();
  }
}

/** The house/foliage atlas: flat near-white fills (multiplied by vertex colour) with gouache marks inside. */
function paintAtlas(seed) {
  const S = 1024, c = canvas(S, S), g = c.getContext('2d'), R = mulberry32(hashSeed(seed + ':atlas2'));
  const rect = (r) => [r[0] * S, (1 - r[3]) * S, (r[2] - r[0]) * S, (r[3] - r[1]) * S];   // canvas x, y, w, h
  const clip = (r, fn) => { const [x, y, w, h] = rect(r); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(x, y, w, h); g.restore(); };
  g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, S, S);
  const DK = [196, 188, 178], LT = [255, 252, 246], INK = [92, 62, 44];

  clip(REG.wall, (x, y, w, h) => {
    g.fillStyle = '#eeebe6'; g.fillRect(x, y, w, h);
    // strokes follow the form: long horizontal drags across the whole face, as a brush laid along the wall
    dryBrush(g, R, x - 80, y, w + 80, h, 46, DK, LT, [180, 420], [6, 14], 0);
    hatch(g, R, x, y, w, h, 10, [170, 160, 150], 0.28);
    scratches(g, R, x, y, w, h, 260, [150, 138, 128], 0.45);
    scratches(g, R, x, y, w, h, 120, [255, 255, 255], 0.6);
  });
  clip(REG.roof, (x, y, w, h) => {
    g.fillStyle = '#eeebe6'; g.fillRect(x, y, w, h);
    dryBrush(g, R, x, y - 60, w, h + 60, 40, [200, 180, 170], LT, [140, 320], [5, 12], Math.PI / 2);   // down the slope
    // scallop rows as simple drawn marks: a wobbly dark U per tile, rows parallel to the eave (canvas bottom = eave)
    const rows = 7, cols = 8, rh = h / rows, cw = w / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * cw * 0.5, yy = y + r * rh + rh * 0.45;
      for (let k = -1; k <= cols; k++) {
        const cx = x + off + k * cw + cw / 2 + (R() - 0.5) * 4;
        g.strokeStyle = rgba(INK[0] + 30, INK[1] + 10, INK[2], 0.55 + R() * 0.25); g.lineWidth = 2.5 + R() * 1.5;
        g.beginPath();
        for (let s = 0; s <= 10; s++) {
          const a = Math.PI * (0.08 + 0.84 * s / 10), px = cx + Math.cos(a) * cw * 0.46, py = yy + Math.sin(a) * rh * 0.5 + (R() - 0.5) * 1.5;
          if (s === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.stroke();
      }
    }
    scratches(g, R, x, y, w, h, 160, [140, 110, 100], 0.4);
  });
  clip(REG.white, (x, y, w, h) => { g.fillStyle = '#f2efe8'; g.fillRect(x, y, w, h); scratches(g, R, x, y, w, h, 40, [200, 190, 180], 0.4); });
  clip(REG.wood, (x, y, w, h) => {
    g.fillStyle = '#ece6de'; g.fillRect(x, y, w, h);
    for (let i = 0; i < 16; i++) {
      g.strokeStyle = rgba(INK[0], INK[1], INK[2], 0.35 + R() * 0.2); g.lineWidth = 1.5 + R();
      const yy = y + R() * h; g.beginPath(); g.moveTo(x, yy);
      for (let k = 1; k <= 6; k++) g.lineTo(x + (k / 6) * w, yy + (R() - 0.5) * 4); g.stroke();
    }
    dryBrush(g, R, x, y, w, h, 20, DK, LT);
  });
  clip(REG.foliage, (x, y, w, h) => {
    g.fillStyle = '#ebe9e4'; g.fillRect(x, y, w, h);
    dryBrush(g, R, x, y, w, h, 40, [185, 190, 185], LT, [30, 90]);
    // crowns map u around the circumference (~π × the height): marks are drawn narrow in u to land round
    hatch(g, R, x, y + h * 0.1, w, h * 0.8, 50, [70, 80, 82], 0.45, [10, 22]);
    for (let i = 0; i < 230; i++) {
      const cx = x + R() * w, cy = y + h * (0.08 + 0.84 * R()), ry = 4 + R() * 7, rx = ry * (0.3 + R() * 0.12), v = 40 + R() * 40;
      g.fillStyle = rgba(v * 0.9, v * 0.85, v * 0.8, 0.8);
      g.beginPath(); g.ellipse(cx, cy, rx, ry, (R() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
    }
    scratches(g, R, x, y, w, h, 160, [255, 250, 235], 0.55, [0.6, 1.6]);
    // light dabs: keep dark crowns readable against the ground at night (round 3)
    for (let i = 0; i < 70; i++) {
      const cx = x + R() * w, cy = y + h * (0.1 + 0.6 * R()), ry = 4 + R() * 5, rx = ry * 0.4;
      g.fillStyle = rgba(255, 246, 220, 0.85);
      g.beginPath(); g.ellipse(cx, cy, rx, ry, (R() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
    }
  });
  clip(REG.stroke, (x, y, w, h) => { g.fillStyle = '#f0ede8'; g.fillRect(x, y, w, h); dryBrush(g, R, x, y, w, h, 20, DK, LT); });
  return toTex(c);
}

/** Material through the shared paint factory; the painted map is attached here (paint.js may also accept it). */
function mat(ctx, opts, map) {
  const m = ctx.paint.make({ ...opts, map });
  if (map && 'map' in m && !m.map) { m.map = map; m.needsUpdate = true; }
  m.userData.worldOwned = true;
  return m;
}

// ---- module --------------------------------------------------------------------------------------
export function create(ctx) {
  const { scene, layout } = ctx;
  const root = new THREE.Group(); root.name = 'world';
  scene.add(root);
  const atlas = paintAtlas(ctx.seed);
  const kit = { THREE, mute, dryBrush, hatch, scratches, Builder, polyGeo, hexa, REG, inset, WHITE_UV, lin, vnoise, fbm2, hash2, mat, canvas, toTex, rgba, atlas, mulberry32, hashSeed };

  const parts = [];
  const add = (name, fn) => { try { const p = fn(ctx, root, kit); p.name = name; parts.push(p); } catch (e) { ctx.logError(`world ${name}`, e); } };
  add('ground', createGround);
  add('houses', createHouses);
  add('plants', createPlants);
  add('fish', createFish);

  const occluders = [];
  for (const p of parts) if (p.occluders) occluders.push(...p.occluders);
  const housesPart = parts.find((p) => p.name === 'houses');
  ctx.world = {
    root, occluders,
    get windows() { return housesPart ? housesPart.windowStats() : { count: 0, lit: 0 }; },
  };

  return {
    update(dt, t) { for (const p of parts) p.update?.(dt, t); },
    check() {
      const invariants = [], info = {};
      for (const p of parts) {
        const r = p.check?.(); if (!r) continue;
        invariants.push(...(r.invariants || []));
        Object.assign(info, r.info || {});
      }
      // floatingProps summed over parts
      const fl = invariants.filter((i) => i.name.startsWith('floating:'));
      const nFloat = fl.reduce((s, i) => s + (i.value?.length || 0), 0);
      const out = invariants.filter((i) => !i.name.startsWith('floating:'));
      out.push({ name: 'floatingProps', ok: nFloat === 0, value: nFloat === 0 ? 0 : fl.flatMap((i) => i.value).slice(0, 12) });
      // selfLitDecals: only window glass may be unlit or emissive
      const selfLit = [];
      root.traverse((o) => {
        if (!o.isMesh || !o.material || o.userData.raycastOnly) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.userData.windowGlass) continue;
          const unlit = m.isMeshBasicMaterial || m.userData.paintKind === 'glow' || (m.isShaderMaterial && m.userData.unlit);
          const emissive = m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) * (m.emissiveIntensity ?? 1) > 1e-4;
          if (unlit || emissive) selfLit.push(o.name || o.parent?.name || 'mesh');
        }
      });
      out.push({ name: 'selfLitDecals', ok: selfLit.length === 0, value: selfLit.length });
      // own draw calls / triangles (main pass, before culling)
      let calls = 0, tris = 0, casters = 0;
      root.traverseVisible((o) => {
        if (!o.isMesh) return;
        calls++; if (o.castShadow) casters++;
        const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count;
        tris += (n / 3) * (o.isInstancedMesh ? o.count : 1);
      });
      info.render = { calls, shadowCasters: casters, triangles: Math.round(tris) };
      return { invariants: out, info };
    },
    dispose() {
      for (const p of parts) p.dispose?.();
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      atlas.dispose();
      scene.remove(root);
    },
  };
}
