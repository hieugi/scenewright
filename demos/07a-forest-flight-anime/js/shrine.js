// Japanese objects along the path (round 2, SCENE-BRIEF 8.7): weathered vermilion wooden torii gate with shimenawa rope and shide paper, a pair of stone tōrō lanterns,
// mossy standing stones, a stone path under the gate. Schedule and placement are pure functions of the seed (flight.js ensureShrines); the flight path goes through the gate.
// One mesh per site (1 draw call), built on approach, freed once passed (like water). Material: the scene's static material (banded shading,
// same fog) — aMat code: 3 stone (moss on top), 4 painted wood (weathered), 5 rope / paper.
import * as THREE from 'three';
import { Builder } from './geom.js';
import { mulberry32 } from './core.js';

const VERM = [0.6, 0.12, 0.05], BLACK = [0.05, 0.045, 0.04], STONE = [0.48, 0.49, 0.44], ROPE = [0.62, 0.52, 0.3], PAPER = [0.88, 0.88, 0.84];
const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L]; };
// box in a local frame (u along the path, v across, y up), rotated to the path direction
function box(B, X, u0, u1, v0, v1, y0, y1, col, mat, lift = null) {
  const C = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const top = (u, v) => y1 + (lift ? lift(v) : 0), bot = (u, v) => y0 + (lift ? lift(v) : 0);
  const face = (pts, n) => { const b0 = B.p.length / 3; for (const [u, v, y] of pts) { const [x, z] = X(u, v), nn = X.dir(n[0], n[2]); B.v(x, y, z, nn[0], n[1], nn[1], col, mat, 0, 1); } B.quad(b0, b0 + 1, b0 + 2, b0 + 3); };
  face(C.map(([u, v]) => [u, v, top(u, v)]).reverse(), [0, 1, 0]);
  face(C.map(([u, v]) => [u, v, bot(u, v)]), [0, -1, 0]);
  const sides = [[[u0, v0], [u1, v0], [0, 0, -1]], [[u1, v0], [u1, v1], [1, 0, 0]], [[u1, v1], [u0, v1], [0, 0, 1]], [[u0, v1], [u0, v0], [-1, 0, 0]]];
  for (const [[ua, va], [ub, vb], n] of sides) face([[ua, va, bot(ua, va)], [ub, vb, bot(ub, vb)], [ub, vb, top(ub, vb)], [ua, va, top(ua, va)]], [n[0], 0, n[2]]);
}
function cyl(B, X, u, v, y0, y1, r0, r1, seg, col, mat, cap = true) {
  const base = B.p.length / 3;
  for (const [y, r] of [[y0, r0], [y1, r1]]) for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, du = Math.cos(a) * r, dv = Math.sin(a) * r, [x, z] = X(u + du, v + dv), nn = X.dir(Math.cos(a), Math.sin(a)); B.v(x, y, z, nn[0], 0, nn[1], col, mat, 0, 1); }
  for (let i = 0; i < seg; i++) B.quad(base + i, base + seg + 1 + i, base + seg + 2 + i, base + i + 1);
  if (cap) { const [x, z] = X(u, v), c = B.v(x, y1, z, 0, 1, 0, col, mat, 0, 1), t0 = base + seg + 1; for (let i = 0; i < seg; i++) B.tri(t0 + i + 1, c, t0 + i); }
}
function rockBlob(B, X, u, v, y, rx, ry, rz, col, seed, mossLow = false) {
  const ico = new THREE.IcosahedronGeometry(1, 2), P = ico.attributes.position, base = B.p.length / 3, r = mulberry32(seed);
  const ph = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i < P.count; i++) { const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), j = 1 + 0.08 * Math.sin(px * 3 + ph[0]) * Math.sin(pz * 2.5 + ph[1]) + 0.05 * Math.sin(py * 4 + ph[2]);
    const [x, z] = X(u + px * rx * j, v + pz * rz * j), nn = X.dir(px / rx, pz / rz), n = norm(nn[0], py / ry, nn[1]); B.v(x, y + py * ry * j, z, n[0], n[1], n[2], col, 3, mossLow ? -1 : 0, 0.6 + 0.4 * (0.5 + 0.5 * py)); }
  for (let i = 0; i < P.count; i += 3) B.tri(base + i, base + i + 1, base + i + 2);
}

export function buildShrine(F, sh) {
  const B = new Builder(), { P } = F.shrineParts(sh), c = Math.cos(sh.hd), s = Math.sin(sh.hd);
  const X = (u, v) => { const p = P(u, v); return [p[0] - sh.x, p[1] - sh.z]; };
  X.dir = (du, dv) => [c * du - s * dv, s * du + c * dv];
  const G = (u, v) => { const p = P(u, v); return F.ground(p[0], p[1]); };
  const r = mulberry32(sh.rnd), H = sh.H + sh.y, half = sh.half;
  // torii: two posts (black stone bases), lower beam nuki, upper beam shimaki + kasagi curving up at both ends, central strut gakuzuka
  for (const sd of [-1, 1]) { const gy = G(0, sd * half) - 0.1; cyl(B, X, 0, sd * half, gy, gy + 0.55, 0.27, 0.25, 10, BLACK, 4, false); cyl(B, X, 0, sd * half, gy + 0.5, H + 0.05, 0.22, 0.19, 10, VERM, 4, false); }
  box(B, X, -0.13, 0.13, -(half + 0.55), half + 0.55, H - 1.1, H - 0.85, VERM, 4);
  box(B, X, -0.2, 0.2, -(half + 0.85), half + 0.85, H - 0.05, H + 0.25, VERM, 4, (v) => 0.2 * Math.pow(Math.abs(v) / (half + 0.85), 3));
  box(B, X, -0.27, 0.27, -(half + 1.15), half + 1.15, H + 0.25, H + 0.48, BLACK, 4, (v) => 0.42 * Math.pow(Math.abs(v) / (half + 1.15), 3));
  box(B, X, -0.1, 0.1, -0.16, 0.16, H - 0.85, H - 0.05, VERM, 4);
  // shimenawa: twisted straw rope sagging between the posts, a few zigzag shide paper strips
  { const N = 20, yR = (k) => H - 1.15 - 0.3 * (1 - Math.pow(2 * k / N - 1, 2)), base = B.p.length / 3, seg = 6;
    for (let k = 0; k <= N; k++) { const v = -half + 2 * half * k / N, yy = yR(k), rad = 0.09 + 0.05 * Math.sin(Math.PI * k / N);
      for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2 + k * 0.9, du = Math.cos(a) * rad, dy = Math.sin(a) * rad, [x, z] = X(du, v), nn = X.dir(Math.cos(a), 0); B.v(x, yy + dy, z, nn[0], Math.sin(a), nn[1], ROPE, 5, 0.3, 0.9); } }
    for (let k = 0; k < N; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, b, b + 1, a + 1); }
    for (const kk of [5, 10, 15]) { const v = -half + 2 * half * kk / N, y0 = yR(kk) - 0.1, w = 0.07;
      for (let z = 0; z < 4; z++) { const ya = y0 - z * 0.11, yb = ya - 0.12, o = (z % 2 ? 1 : -1) * 0.05, b0 = B.p.length / 3, [x1, z1] = X(0.02, v - w + o), [x2, z2] = X(0.02, v + w + o), [x3, z3] = X(0.02, v + w - o), [x4, z4] = X(0.02, v - w - o), nn = X.dir(1, 0);
        B.v(x1, ya, z1, nn[0], 0, nn[1], PAPER, 5, 0.6, 1); B.v(x2, ya, z2, nn[0], 0, nn[1], PAPER, 5, 0.6, 1); B.v(x3, yb, z3, nn[0], 0, nn[1], PAPER, 5, 0.6, 1); B.v(x4, yb, z4, nn[0], 0, nn[1], PAPER, 5, 0.6, 1); B.quad(b0, b0 + 1, b0 + 2, b0 + 3); } } }
  // pair of stone tōrō lanterns
  for (const sd of [-1, 1]) { const u = -4.5, v = sd * 3.6, gy = G(u, v) - 0.05;
    cyl(B, X, u, v, gy, gy + 0.22, 0.42, 0.38, 6, STONE, 3); cyl(B, X, u, v, gy + 0.22, gy + 1.05, 0.15, 0.13, 8, STONE, 3, false); cyl(B, X, u, v, gy + 1.05, gy + 1.2, 0.36, 0.33, 6, STONE, 3);
    box(B, X, u - 0.24, u + 0.24, v - 0.24, v + 0.24, gy + 1.2, gy + 1.62, STONE, 3);
    box(B, X, u - 0.25, u + 0.25, v - 0.1, v + 0.1, gy + 1.3, gy + 1.52, [0.95, 0.8, 0.45], 5); // paper window
    cyl(B, X, u, v, gy + 1.62, gy + 1.98, 0.62, 0.06, 6, STONE, 3); cyl(B, X, u, v, gy + 1.98, gy + 2.12, 0.08, 0.02, 6, STONE, 3); }
  // mossy standing stones
  { const [u, v] = sh.stoneOff; rockBlob(B, X, u, v, G(u, v) + sh.stoneH * 0.42, 0.55, sh.stoneH * 0.55, 0.45, STONE, sh.rnd + 3); }
  // stone path: flat slabs along the flight path under the gate
  for (let u = -14; u <= 6; u += 1.15 + 0.3 * r()) { const v = (r() - 0.5) * 0.9, ra = 0.32 + 0.16 * r(); rockBlob(B, X, u, v, G(u, v) - 0.02, ra, 0.07, ra * (0.75 + 0.3 * r()), [0.52, 0.52, 0.48], sh.rnd + Math.round(u * 10), true); }
  const g = B.geometry(); g.computeBoundingSphere(); return g;
}

export class Shrines {
  constructor(G) { this.G = G; this.F = G.F; this.items = new Map(); this.root = new THREE.Group(); G.scene.add(this.root); this.origin = [0, 0]; this.built = 0; this.disposed = 0; this.mat = null; }
  update(sCam) {
    const F = this.F, want = F.shrinesNear(sCam - 120, sCam + 260, []), keys = new Set(want.map((w) => w.k));
    for (const [k, m] of this.items) if (!keys.has(k)) { this.root.remove(m); m.geometry.dispose(); this.items.delete(k); this.disposed++; }
    for (const sh of want) if (!this.items.has(sh.k)) { const m = new THREE.Mesh(buildShrine(F, sh), this.mat); m.userData.sh = sh; m.position.set(sh.x - this.origin[0], 0, sh.z - this.origin[1]); this.root.add(m); this.items.set(sh.k, m); this.built++; }
  }
  rebase(ox, oz) { this.origin = [ox, oz]; for (const m of this.items.values()) { const sh = m.userData.sh; m.position.set(sh.x - ox, 0, sh.z - oz); } }
}
