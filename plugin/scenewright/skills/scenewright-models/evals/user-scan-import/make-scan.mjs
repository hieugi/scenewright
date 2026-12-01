#!/usr/bin/env node
// make-scan.mjs — generate a simulated "phone scan" with all the usual faults, to test the intake step (intake.md):
//   - OBJ + MTL, ~810k triangles, NO normals
//   - cm units (a ~30 cm loaf → ~30 in the file), Z up
//   - a tabletop patch (round disc) stuck under it, as when the scan app doesn't cut the ground
//   - MTL points to the texture by an absolute Windows path (the real file sits next to it, same name)
//   - a 4096² texture with baked lighting (lit from one side, contact shadow)
// Deterministic (no time-based randomness). Run: node make-scan.mjs <out-dir>   (~20 s, ~60 MB)
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const out = process.argv[2] || 'scan';
mkdirSync(out, { recursive: true });

// ---------------------------------------------------------------- deterministic noise
const ih = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const sm = (t) => t * t * (3 - 2 * t);
function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
  const a = ih(xi, yi), b = ih(xi + 1, yi), c = ih(xi, yi + 1), d = ih(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f, y * f); f *= 2.03; a *= 0.5; } return s / (1 - 0.5 ** o); };

// ---------------------------------------------------------------- loaf shape (cm, Z up)
const L = 15, W = 6.2, H = 8.5, BOTTOM = 0.9; // half length, half width, dome height, base depth
// θ around the long axis (x); s along the length. Diagonal scoring grooves on top.
function groove(th, s) {
  const top = Math.sin(th);
  if (top < 0.35) return 0;
  let g = 0;
  for (const c of [0.28, 0.5, 0.72]) { const d = s - c - 0.07 * Math.cos(th); g = Math.max(g, Math.exp(-((d / 0.022) ** 2))); }
  return g * sm(Math.min(1, (top - 0.35) / 0.3));
}
function surf(th, s) {
  const p = Math.pow(Math.max(0, 1 - (2 * s - 1) ** 2), 0.42);
  const st = Math.sin(th), ct = Math.cos(th);
  const x = (s - 0.5) * 2 * L;
  let y = W * ct * p;
  let z = st >= 0 ? H * st * p : -BOTTOM * Math.pow(-st, 0.25) * p;
  const bump = (fbm(th * 9, s * 26, 4) - 0.5) * 0.45 * p - groove(th, s) * 0.85;
  // displace outward from the cross-section
  const nl = Math.hypot(ct, st) || 1;
  y += (ct / nl) * bump; z += Math.max(st, 0) / nl * bump;
  return [x, y, z + BOTTOM]; // loaf base at z ≈ 0
}

const NT = 900, NS = 450;          // 900 × 450 × 2 ≈ 810k triangles
const DR = 40, DSEG = 256, DISC_R = 22, DISC_Z = -0.12; // scanned-in tabletop patch
const V_SPLIT = 0.92;              // texture: v < 0.92 is bread, the rest is tabletop

const obj = createWriteStream(join(out, 'bread_scan.obj'));
const w = (s) => obj.write(s);
w('# exported by phone scanner app\nmtllib bread_scan.mtl\no bread_scan\n');
let buf = [];
const flush = () => { if (buf.length) { w(buf.join('')); buf = []; } };
for (let j = 0; j <= NS; j++) {
  for (let i = 0; i <= NT; i++) {
    const [x, y, z] = surf((i / NT) * 2 * Math.PI, j / NS);
    buf.push(`v ${x.toFixed(4)} ${y.toFixed(4)} ${z.toFixed(4)}\n`);
  }
  if (buf.length > 20000) flush();
}
for (let r = 0; r <= DR; r++) for (let k = 0; k < DSEG; k++) {
  const rad = (r / DR) * DISC_R, a = (k / DSEG) * 2 * Math.PI;
  const zz = DISC_Z + (fbm(rad * Math.cos(a) * 0.3 + 50, rad * Math.sin(a) * 0.3, 2) - 0.5) * 0.06;
  buf.push(`v ${(rad * Math.cos(a)).toFixed(4)} ${(rad * Math.sin(a)).toFixed(4)} ${zz.toFixed(4)}\n`);
}
flush();
for (let j = 0; j <= NS; j++) { for (let i = 0; i <= NT; i++) buf.push(`vt ${(i / NT).toFixed(5)} ${((j / NS) * V_SPLIT).toFixed(5)}\n`); if (buf.length > 20000) flush(); }
for (let r = 0; r <= DR; r++) for (let k = 0; k < DSEG; k++) {
  const rad = r / DR, a = (k / DSEG) * 2 * Math.PI;
  buf.push(`vt ${(0.5 + 0.48 * rad * Math.cos(a) * 0.5 + 0.25).toFixed(5)} ${(V_SPLIT + 0.005 + (1 - V_SPLIT - 0.01) * (0.5 + 0.5 * rad * Math.sin(a))).toFixed(5)}\n`);
}
flush();
w('usemtl bread_scan_mat\n');
const row = NT + 1;
for (let j = 0; j < NS; j++) {
  for (let i = 0; i < NT; i++) {
    const a = j * row + i + 1, b = a + 1, c = a + row, d = c + 1;
    buf.push(`f ${a}/${a} ${b}/${b} ${d}/${d}\nf ${a}/${a} ${d}/${d} ${c}/${c}\n`);
  }
  if (buf.length > 20000) flush();
}
const base = (NS + 1) * row;
for (let r = 0; r < DR; r++) for (let k = 0; k < DSEG; k++) {
  const k2 = (k + 1) % DSEG;
  const a = base + r * DSEG + k + 1, b = base + r * DSEG + k2 + 1, c = base + (r + 1) * DSEG + k + 1, d = base + (r + 1) * DSEG + k2 + 1;
  buf.push(`f ${a}/${a} ${d}/${d} ${b}/${b}\nf ${a}/${a} ${c}/${c} ${d}/${d}\n`); // faces up (+Z)
}
flush();
obj.end();

writeFileSync(join(out, 'bread_scan.mtl'),
  'newmtl bread_scan_mat\nKa 1.000 1.000 1.000\nKd 1.000 1.000 1.000\nKs 0.000 0.000 0.000\nd 1.0\nillum 1\n' +
  'map_Kd C:\\Users\\scanner\\Documents\\Scans\\bread\\bread_scan_texture.png\n');

// ---------------------------------------------------------------- 4096² texture with baked lighting
const N = 4096, raw = Buffer.alloc((N * 3 + 1) * N);
const Lg = [0.35, 0.55, 0.76]; // light direction during the scan (lit from +y, from above)
for (let py = 0; py < N; py++) {
  const v = 1 - (py + 0.5) / N; // PNG rows top-down, OBJ v bottom-up
  const o = py * (N * 3 + 1); raw[o] = 0;
  for (let px = 0; px < N; px++) {
    const u = (px + 0.5) / N;
    let r, g, b;
    if (v < V_SPLIT) {
      const th = u * 2 * Math.PI, s = v / V_SPLIT, st = Math.sin(th), ct = Math.cos(th);
      const n = fbm(u * 180, s * 90, 5), gr = groove(th, s);
      // golden-brown crust, darker on top, paler and floury at the base; cream-colored groove interiors
      const top = Math.max(0, st);
      r = 0.80 - 0.22 * top + 0.12 * (n - 0.5); g = 0.55 - 0.2 * top + 0.1 * (n - 0.5); b = 0.28 - 0.12 * top + 0.06 * (n - 0.5);
      if (st < -0.2) { const f = Math.min(1, (-st - 0.2) * 2); r += (0.86 - r) * f * 0.6; g += (0.78 - g) * f * 0.6; b += (0.62 - b) * f * 0.6; }
      r += (0.95 - r) * gr; g += (0.86 - g) * gr; b += (0.66 - b) * gr;
      const lam = Math.max(0, ct * Lg[1] + st * Lg[2]);
      const shade = 0.42 + 0.68 * lam + 0.25 * Math.pow(lam, 24) * (1 - gr); // baked-in highlight
      r *= shade; g *= shade; b *= shade;
    } else {
      // scanned-in tabletop: beige gray, dark contact shadow in the middle
      const t = (v - V_SPLIT) / (1 - V_SPLIT), dx = (u - 0.5) * 2, dy = (t - 0.5) * 2;
      const n = fbm(u * 60 + 9, t * 60, 4), rr = Math.hypot(dx, dy);
      const sh = 0.45 + 0.55 * sm(Math.min(1, rr / 0.6));
      r = (0.62 + 0.1 * n) * sh; g = (0.58 + 0.1 * n) * sh; b = (0.52 + 0.08 * n) * sh;
    }
    const q = o + 1 + px * 3;
    raw[q] = Math.max(0, Math.min(255, r * 255)); raw[q + 1] = Math.max(0, Math.min(255, g * 255)); raw[q + 2] = Math.max(0, Math.min(255, b * 255));
  }
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (bytes) => { let c = 0xffffffff; for (const x of bytes) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(join(out, 'bread_scan_texture.png'), Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0)),
]));
console.log(`generated ${out}/bread_scan.obj (~${((NT * NS * 2 + DR * DSEG * 2) / 1000).toFixed(0)}k triangles), .mtl, texture ${N}²`);
