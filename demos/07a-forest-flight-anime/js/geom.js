// Shapes built in code (instanced or merged into the chunk's static mesh). Cartoon-simplified shapes: tapered trunk cylinders,
// canopies of soft "skirt" tiers, grass blades as strips, rocks as lumpy round blobs. Vertex attributes:
//   color = hand-picked base color (albedo); aMat = (material type, wind sway); aAO = occlusion inside the canopy / at the base.
import * as THREE from 'three';
import { mulberry32, vnoise2 } from './core.js';

export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.ao = []; this.uv = []; this.i = []; this.ct = []; this.cl = []; this.ext = null; this.tree = false; }
  // ext = { ctr: [x,y,z], cl: [tier u, cluster hash, detail 0/1, type] }: for tree canopies (the shader varies them per cluster)
  v(x, y, z, nx, ny, nz, col, mat = 0, sway = 0, ao = 1, u = 0, vv = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.m.push(mat, sway); this.ao.push(ao); this.uv.push(u, vv);
    const e = this.ext; if (e) { this.ct.push(e.ctr ? e.ctr[0] : x, e.ctr ? e.ctr[1] : y, e.ctr ? e.ctr[2] : z); this.cl.push(...e.cl); } else { this.ct.push(x, y, z); this.cl.push(-1, 0, 0, 3); }
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 2));
    g.setAttribute('aAO', new THREE.Float32BufferAttribute(this.ao, 1));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.tree) { g.setAttribute('aCtr', new THREE.Float32BufferAttribute(this.ct, 3)); g.setAttribute('aCl', new THREE.Float32BufferAttribute(this.cl, 4)); }
    g.setIndex(this.i);
    return g;
  }
}
const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L]; };

// tapered tube along y: rings = [[y, r], ...]; slightly bulged normals (soft toon)
function tube(B, rings, seg, col, mat, sway = 0, ao0 = 1, ao1 = 1, jitter = 0, seed = 1, capTop = false) {
  const base = B.p.length / 3;
  for (let k = 0; k < rings.length; k++) {
    const [y, r] = rings[k], t = k / (rings.length - 1);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, j = 1 + jitter * vnoise2(i * 1.7, k * 1.3, seed);
      const dr = k < rings.length - 1 ? (rings[k + 1][1] - r) / Math.max(1e-3, rings[k + 1][0] - y) : 0;
      const nn = norm(Math.cos(a), -dr, Math.sin(a));
      B.v(Math.cos(a) * r * j, y, Math.sin(a) * r * j, nn[0], nn[1], nn[2], col, mat, sway * t, ao0 + (ao1 - ao0) * t, i / seg, y);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) {
    const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, b, b + 1, a + 1);
  }
  if (capTop) { const [y] = rings[rings.length - 1]; const c = B.v(0, y + 0.001, 0, 0, 1, 0, col, mat, sway, ao1, 0.5, y); const last = base + (rings.length - 1) * (seg + 1); for (let i = 0; i < seg; i++) B.tri(last + i, c, last + i + 1); }
}

// ---------------- old broadleaf tree (round 2, SCENE-BRIEF 8.7): curved twisted trunk, flared lobed base, surface roots crawling on the ground, horizontal branches
// from the fork, canopy of PAINTED LEAF CLUMPS (camera-facing cards, normals built from the clump sphere) + dark canopy core. Canonical frame: 22 m tall, trunk
// radius 0.5 m, fork at 8.8 m, canopy radius 6 m (branch tips ≤ 4.4 m + half card 1.6 m). The shader adjusts per instance: fork height (to keep
// the corridor under the canopy), canopy width, trunk curvature, clumps kept / dropped by variant ⇒ 1 draw call for every shape.
// Attributes: aCtr = card center (leaf card) or the vertex itself; aCl = (1 canopy | −1 trunk, clump hash, detail (shrinks with distance),
// type: 0 leaf card, 1 branch, 2 core, 3 trunk / root). lod 0 = near (full), lod 1 = mid (coarse part, matching the coarse part of lod 0).
export const OAK_GEO = { h: 22, r: 0.5, fork: 8.8, crownR: 6.8 };
export const BARK = [0.42, 0.44, 0.37], LEAF = [0.16, 0.3, 0.16], DEADW = [0.36, 0.3, 0.24];
const curveXZ = (y) => [0.45 * Math.sin(y * 0.21 + 0.5) - 0.45 * Math.sin(0.5), 0.32 * Math.sin(y * 0.16 + 1.1) - 0.32 * Math.sin(1.1)]; // slight S-curved trunk
// tube through points (branches, roots): n-sided cross-section, interpolated radius
function chain(B, pts, rad, seg, col, mat, sway, ao) {
  const base = B.p.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k], q = pts[Math.min(pts.length - 1, k + 1)], o = pts[Math.max(0, k - 1)];
    const t = norm(q[0] - o[0], q[1] - o[1], q[2] - o[2]), a = norm(-t[2], 0.0001, t[0]), b = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
    for (let i = 0; i <= seg; i++) { const g = i / seg * Math.PI * 2, c = Math.cos(g), s = Math.sin(g), n = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
      B.v(p[0] + n[0] * rad[k], p[1] + n[1] * rad[k], p[2] + n[2] * rad[k], n[0], n[1], n[2], col, mat, sway * k / (pts.length - 1), ao, i / seg, p[1]); }
  }
  for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, b, b + 1, a + 1); }
}
export function oakGeometry(lod = 0) {
  const B = new Builder(), H = OAK_GEO.h, R = OAK_GEO.r, FK = OAK_GEO.fork, near = lod === 0;
  B.tree = true;
  const rr = mulberry32(23);
  // trunk: rings with centers offset along the curve, base lobes (4 lobes) flaring over the bottom 2.5 m
  { const Y = near ? [-0.5, 0, 0.4, 1.0, 2.0, 3.5, 5.5, 7.5, FK, 11, 14, 17.5] : [-0.5, 0.6, 2.5, 6, FK, 13, 17.5];
    const RF = (y) => R * (y < 0 ? 2.0 : y < 0.4 ? 2.0 - 0.75 * y : y < 2 ? 1.7 - 0.4 * (y - 0.4) / 1.6 : y <= FK ? 1.06 - 0.2 * (y - 2) / (FK - 2) : 0.86 - 0.62 * (y - FK) / (17.5 - FK));
    const seg = near ? 10 : 6, base = B.p.length / 3;
    B.ext = { cl: [-1, 0, 0, 3] };
    for (let k = 0; k < Y.length; k++) { const y = Y[k], c = curveXZ(y), r0 = RF(y);
      for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, lobe = 1 + 0.24 * Math.max(0, Math.cos(4 * a + 0.7)) * (1 - Math.min(1, Math.max(0, y) / 2.0));
        const rad = r0 * lobe, nn = norm(Math.cos(a), 0.15, Math.sin(a)); B.ext = { cl: [-1, 0, 0, 3] };
        B.v(c[0] + Math.cos(a) * rad, y, c[1] + Math.sin(a) * rad, nn[0], nn[1], nn[2], BARK, 1, y > FK ? 0.3 : 0, y < 1 ? 0.7 : 1, i / seg, y); } }
    for (let k = 0; k < Y.length - 1; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, b, b + 1, a + 1); }
  }
  // surface roots (near): crawl out from the base lobes, sinking gradually into the ground
  if (near) for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.7 / 4 + (rr() - 0.5) * 0.4, L = 2.2 + 1.4 * rr(), ca = Math.cos(a), sa = Math.sin(a), w = (rr() - 0.5) * 0.6;
    B.ext = { cl: [-1, rr(), 1, 3] };
    chain(B, [[ca * R * 1.1, 0.55, sa * R * 1.1], [ca * (R * 1.2 + 0.7) - sa * w * 0.3, 0.06, sa * (R * 1.2 + 0.7) + ca * w * 0.3], [ca * (R + L) - sa * w, -0.7, sa * (R + L) + ca * w]], [0.3, 0.2, 0.06], 6, BARK, 1, 0, 0.8); // root sinks gradually into the ground
  }
  // branches and leaf clumps
  const clumps = [];
  const cF = curveXZ(FK), fork = [cF[0], FK, cF[1]];
  for (let i = 0; i < 5; i++) { // lower horizontal branches: sticking out, tips slightly upturned
    const a = i / 5 * Math.PI * 2 + (rr() - 0.5) * 0.5, ca = Math.cos(a), sa = Math.sin(a), L = 3.6 + 0.8 * rr(), yEnd = 10.6 + 1.2 * rr(), h = rr();
    const st = [fork[0] + ca * 0.2, FK + 0.15 + i * 0.55, fork[2] + sa * 0.2]; // branches alternate, not all at one height
    const mid = [fork[0] + ca * L * 0.5, st[1] + 0.8 + 0.5 * rr(), fork[2] + sa * L * 0.5], end = [fork[0] + ca * L, yEnd + i * 0.3, fork[2] + sa * L];
    B.ext = { cl: [1, h, 0, 1] };
    chain(B, near ? [st, mid, end] : [st, end], near ? [0.3, 0.17, 0.08] : [0.26, 0.08], near ? 5 : 3, BARK, 1, 0.5, 0.85);
    clumps.push([end[0], end[1] + 0.5, end[2], 2.35, 1, h]);                                                    // branch tip: always kept
    clumps.push([mid[0] * 0.9, mid[1] + 1.5, mid[2] * 0.9, 2.0, 0, rr()]);                                     // mid-branch
    clumps.push([end[0] * 0.75 + (rr() - 0.5), end[1] + 2.4, end[2] * 0.75 + (rr() - 0.5), 2.1, 0, rr()]);      // upper tier above the branch tip
  }
  { const top = [0.3 + fork[0], 17.5, 0.2 + fork[2]];
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.9, ca = Math.cos(a), sa = Math.sin(a), end = [fork[0] + ca * 2.8, 14.2 + rr(), fork[2] + sa * 2.8];
      B.ext = { cl: [1, rr(), near ? 0 : 0, 1] };
      if (near) chain(B, [[fork[0], 11.5, fork[2]], end], [0.2, 0.07], 4, BARK, 1, 0.5, 0.9);
      clumps.push([end[0], end[1] + 0.5, end[2], 2.2, 0, rr()]); }
    for (let i = 0; i < 8; i++) { const a = i * 2.39996 + 0.3, rad = i === 0 ? 0 : 1.6 + 1.8 * rr(); clumps.push([fork[0] + Math.cos(a) * rad, 16.4 + 2.4 * rr() - rad * 0.35, fork[2] + Math.sin(a) * rad, 2.4 - 0.08 * i, i < 2 ? 1 : 0, rr()]); }
    void top;
  }
  // round 3: dropped the canopy core (critic: "rock mass showing in the canopy"); replaced with an outer clump layer around the dome ⇒ clumps overlap in many layers, closed
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.4, rad = 3.3 + 0.9 * rr(); clumps.push([fork[0] + Math.cos(a) * rad, 13.4 + 1.6 * rr(), fork[2] + Math.sin(a) * rad, 2.0, 0, rr()]); }
  for (const [x, y, z, sz, must, h] of clumps) {
    // camera-facing leaf card: position = center + (su·w, sv·w, 0); detail cards (near) offset up – outward
    const dx = x - fork[0], dz = z - fork[2], L = Math.hypot(dx, dz) || 1, ox = dx / L, oz = dz / L, ao = 0.65 + 0.35 * Math.min(1, (y - 9) / 9);
    const card = (cx, cy, cz, w, det) => { B.ext = { ctr: [cx, cy, cz], cl: [1, must ? -1 : h, det, 0] }; const b0 = B.p.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.v(cx + su * w, cy + sv * w * 0.85, cz, ox, 0.3, oz, LEAF, 2, 0.9, ao, su < 0 ? 0 : 0.5, sv < 0 ? 0 : 1);
      B.quad(b0, b0 + 1, b0 + 2, b0 + 3); };
    card(x, y, z, sz, 0);
    if (near) card(x + ox * sz * 0.4, y + sz * 0.45, z + oz * sz * 0.4, sz * 0.62, 1);
  }
  B.ext = null;
  const g = B.geometry(); g.computeBoundingSphere(); g.boundingSphere.center.set(0, 11, 0); g.boundingSphere.radius = 16; return g;
}
function blobK(B, cx, cy, cz, rx, ry, col, detail) { // core blob (ext set by the caller; each vertex is its own "center")
  const ico = new THREE.IcosahedronGeometry(1, detail), P = ico.attributes.position, base = B.p.length / 3, cl = B.ext.cl;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), px = cx + x * rx, py = cy + y * ry, pz = cz + z * rx; B.ext = { cl }; B.v(px, py, pz, x, y, z, col, 2, 0.5, 0.62 + 0.3 * (0.5 + 0.5 * y)); }
  for (let i = 0; i < P.count; i += 3) B.tri(base + i, base + i + 1, base + i + 2);
}
// thin 3-sided stick from p0 to p1 (dead branches, twigs)
function stick(B, p0, p1, r0, r1, col) {
  const d = norm(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), a = norm(-d[2], 0, d[0]), b = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]], b0 = B.p.length / 3;
  for (const [p, r] of [[p0, r0], [p1, r1]]) for (let q = 0; q < 3; q++) { const qa = q / 3 * Math.PI * 2, c = Math.cos(qa), s = Math.sin(qa);
    B.v(p[0] + (a[0] * c + b[0] * s) * r, p[1] + (a[1] * c + b[1] * s) * r, p[2] + (a[2] * c + b[2] * s) * r, a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s, col, 1, 0, 0.85); }
  for (let q = 0; q < 3; q++) { const a0 = b0 + q, a1 = b0 + (q + 1) % 3; B.quad(a0, a1, a1 + 3, a0 + 3); }
}

// ---------------- broadleaf tree (forest edge, meadow): thick trunk, 4–5 main branches, canopy of painted leaf clusters on a dome (normals by cluster center
// blended with the canopy center ⇒ round masses split into painterly light and shadow). Height ~10.6 m, canopy radius ~4.9 m (scaled per instance).
export function broadGeometry() {
  const B = new Builder(), col = [0.32, 0.23, 0.16], leaf = [0.2, 0.36, 0.12];
  B.tree = true;
  tube(B, [[-0.4, 0.5], [0.5, 0.42], [3.2, 0.36], [4.6, 0.28]], 8, col, 1, 0, 0.7, 1, 0.08, 7);
  const r = mulberry32(17), cc = [0, 7.2, 0];
  const blobs = [[0, 7.0, 0, 3.0], [2.4, 6.3, 0.8, 2.3], [-2.2, 6.5, -0.9, 2.4], [0.6, 6.1, -2.5, 2.2], [-0.8, 6.2, 2.4, 2.3], [0.2, 8.7, 0.2, 2.2], [1.7, 8.0, -1.4, 1.9], [-1.6, 8.1, 1.2, 1.9], [2.6, 7.4, 1.9, 1.7], [-2.5, 7.3, -1.9, 1.7]];
  for (const [bx, by, bz, br] of blobs) {
    const L = Math.hypot(bx, bz) || 1;
    if (L > 0.5) stick(B, [0, 4.2, 0], [bx * 0.75, by - br * 0.5, bz * 0.75], 0.2, 0.08, col);
    const h = r();
    // leaf cluster: a few camera-facing cards around the cluster center (pushed out to the sphere), normals built from the sphere in the shader
    const n = 6;
    for (let k = 0; k < n; k++) {
      const yy = k === 0 ? 0.3 : 1 - 2 * (k - 0.5) / (n - 1), rr2 = Math.sqrt(Math.max(0, 1 - yy * yy)), a = k * 2.39996 + h * 6.28;
      const off = k === 0 ? 0 : 0.5, cx = bx + Math.cos(a) * rr2 * br * off, cy = by + yy * br * off * 0.8, cz = bz + Math.sin(a) * rr2 * br * off, w = br * (k === 0 ? 0.95 : 0.62);
      B.ext = { ctr: [cx, cy, cz], cl: [0.5, h, k > 3 ? 1 : 0, 0] };
      const b0 = B.p.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.v(cx + su * w, cy + sv * w, cz, 0, 1, 0, leaf, 2, 0.7, 0.6 + 0.4 * (0.5 + 0.5 * yy), su < 0 ? 0.5 : 1, sv < 0 ? 0 : 1);
      B.quad(b0, b0 + 1, b0 + 2, b0 + 3);
    }
    // dark cluster core (small round blob) so gaps between cards do not show the sky
    B.ext = { ctr: [bx, by, bz], cl: [0.5, h, 0, 2] };
    blob(B, bx, by, bz, br * 0.55, br * 0.45, leaf, 2, 0.5, r, 0, 0.3);
  }
  B.ext = null;
  const g = B.geometry(); g.computeBoundingSphere(); return g;
}
// distant tree card (level 3): one upright card, the shader rotates it about the vertical axis toward the camera
// understory bushes / shrubs / saplings (round 3): clumps of camera-facing leaf cards (no longer smooth round blobs like balls). Canonical: bush ~1 m
// tall, radius ~0.6 m; instances scale. One mesh, one draw call per chunk.
export function bushGeometry() {
  const B = new Builder(), r = mulberry32(71); B.tree = true;
  for (let k = 0; k < 9; k++) {
    const a = k * 2.39996, rad = k === 0 ? 0 : 0.18 + 0.32 * r(), y = 0.38 + 0.5 * (k / 8) + 0.1 * r(), w = 0.34 - 0.012 * k + 0.06 * r();
    const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad; B.ext = { ctr: [cx, y, cz], cl: [1, r(), k > 5 ? 1 : 0, 0] }; const b0 = B.p.length / 3;
    const col = r() < 0.5 ? 0 : 1;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.v(cx + su * w, y + sv * w * 0.85, cz, Math.cos(a), 0.4, Math.sin(a), LEAF, 2, 0.5, 0.6 + 0.4 * (y - 0.3), col * 0.5 + (su < 0 ? 0 : 0.5), sv < 0 ? 0 : 1);
    B.quad(b0, b0 + 1, b0 + 2, b0 + 3);
  }
  B.ext = null; const g = B.geometry(); g.computeBoundingSphere(); g.boundingSphere.radius = 2; return g;
}
export function farTreeGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 20); return g;
}

// lumpy round blob (icosphere subdivided once), low AO on the underside
function blob(B, cx, cy, cz, rx, ry, col, mat, sway, r, detail = 1, aoBottom = 0.45) {
  const ico = new THREE.IcosahedronGeometry(1, detail), P = ico.attributes.position, base = B.p.length / 3, s = r() * 10;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), j = 1 + 0.14 * vnoise2(x * 2 + s, z * 2 + y * 1.3, 5);
    const nn = norm(x, y * 1.1, z);
    B.v(cx + x * rx * j, cy + y * ry * j, cz + z * rx * j, nn[0], nn[1], nn[2], col, mat, sway, aoBottom + (1 - aoBottom) * (0.5 + 0.5 * y), 0, 0);
  }
  const I = ico.index ? ico.index.array : null;
  if (I) for (let i = 0; i < I.length; i += 3) B.tri(base + I[i], base + I[i + 1], base + I[i + 2]);
  else for (let i = 0; i < P.count; i += 3) B.tri(base + i, base + i + 1, base + i + 2);
}

// ---------------- props merged into the chunk's static mesh (a few variants each)
export function propTemplates() {
  const T = {};
  const mk = (fn) => { const B = new Builder(); fn(B); return B; };
  T.bush = [0, 1, 2].map((v) => mk((B) => { const r = mulberry32(31 + v), leaf = [0.2, 0.34, 0.13]; const n = 3 + v;
    for (let i = 0; i < n; i++) { const a = r() * 6.28, d = i ? 0.35 + 0.25 * r() : 0; blob(B, Math.cos(a) * d, 0.42 + 0.15 * r(), Math.sin(a) * d, 0.55 + 0.2 * r(), 0.45 + 0.15 * r(), leaf, 2, 0.6, r, 1, 0.3); } }));
  T.sapling = [0, 1].map((v) => mk((B) => { const r = mulberry32(41 + v), leaf = [0.17, 0.33, 0.13]; // broadleaf sapling (no longer a conical pine shape)
    tube(B, [[-0.1, 0.05], [1.0, 0.025]], 4, BARK, 1, 0, 0.8, 1);
    for (let i = 0; i < 3 + v; i++) { const a = r() * 6.28, d = 0.1 + 0.15 * r(); blob(B, Math.cos(a) * d, 0.7 + 0.35 * r(), Math.sin(a) * d, 0.26 + 0.1 * r(), 0.2 + 0.06 * r(), leaf, 2, 0.8, r, 1, 0.35); } }));
  T.shrub = [0, 1, 2].map((v) => mk((B) => { const r = mulberry32(51 + v), leaf = [[0.2, 0.36, 0.12], [0.26, 0.38, 0.1], [0.17, 0.3, 0.14]][v];
    tube(B, [[-0.1, 0.035], [0.55, 0.025]], 4, BARK, 1, 0, 0.8, 1);
    const n = 3 + v; for (let i = 0; i < n; i++) { const a = r() * 6.28, d = 0.12 + 0.18 * r(), y = 0.45 + 0.4 * (i / n) + 0.1 * r(); blob(B, Math.cos(a) * d, y, Math.sin(a) * d, 0.2 + 0.12 * r(), 0.15 + 0.08 * r(), leaf, 2, 0.8, r, 1, 0.35); } }));
  T.log = [0].map(() => mk((B) => { // along the x axis, length 1 (scaled), radius 1
    const seg = 7, base = B.p.length / 3, wood = [0.30, 0.22, 0.15];
    for (let k = 0; k <= 3; k++) for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28, x = -0.5 + k / 3, j = 1 + 0.06 * Math.sin(i * 3 + k * 2);
      B.v(x, Math.sin(a) * j, Math.cos(a) * j, 0, Math.sin(a), Math.cos(a), wood, 1, 0, Math.sin(a) > -0.3 ? 1 : 0.55, i / seg, x); }
    for (let k = 0; k < 3; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, a + 1, b + 1, b); }
    for (const sx of [-0.5, 0.5]) { const c = B.v(sx, 0, 0, Math.sign(sx), 0, 0, [0.55, 0.4, 0.25], 4, 0, 1); const b0 = B.p.length / 3;
      for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28; B.v(sx, Math.sin(a), Math.cos(a), Math.sign(sx), 0, 0, [0.5, 0.36, 0.22], 4, 0, 1); }
      for (let i = 0; i < seg; i++) sx < 0 ? B.tri(c, b0 + i, b0 + i + 1) : B.tri(c, b0 + i + 1, b0 + i); }
  }));
  T.stump = [0].map(() => mk((B) => { tube(B, [[-0.1, 1.15], [0.3, 1.0], [1.0, 0.92]], 7, BARK, 1, 0, 0.7, 1, 0.1, 4);
    const c = B.v(0, 1.0, 0, 0, 1, 0, [0.62, 0.46, 0.28], 4, 0, 1), b0 = B.p.length / 3; for (let i = 0; i <= 7; i++) { const a = i / 7 * 6.28; B.v(Math.cos(a) * 0.92, 1.0, Math.sin(a) * 0.92, 0, 1, 0, [0.55, 0.4, 0.24], 4, 0, 1); }
    for (let i = 0; i < 7; i++) B.tri(b0 + i, c, b0 + i + 1); }));
  T.rock = [0, 1, 2].map((v) => mk((B) => { const r = mulberry32(61 + v); blob(B, 0, 0.5, 0, 1, 0.55, [0.45, 0.44, 0.40], 3, 0, r, 1, 0.55); }));
  return T;
}

// ---------------- fern: 7–9 arching fronds curving outward, each frond a 4-segment strip with an alpha texture
export function fernGeometry() {
  const B = new Builder(), N = 6, r = mulberry32(3);
  for (let f = 0; f < N; f++) {
    const a = (f / N) * Math.PI * 2 + r() * 0.5, L = 0.8 + 0.3 * r(), W = 0.24 + 0.05 * r(), rise = 0.55 + 0.25 * r();
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx, base = B.p.length / 3, S = 3;
    for (let k = 0; k <= S; k++) {
      const t = k / S, x = t * L, y = rise * L * (Math.sin(t * Math.PI * 0.85) * 0.9) - 0.1 * t * t, w = W * (k === S ? 0.25 : 1);
      const lift = 0.06 * Math.sin(t * Math.PI); // frond slightly cupped
      for (const sd of [-1, 1]) {
        const nn = norm(-dx * 0.35 * Math.cos(t * 2.4), 1, -dz * 0.35 * Math.cos(t * 2.4));
        B.v(dx * x + px * w * sd * 0.5, y + lift * (1 - Math.abs(sd)), dz * x + pz * w * sd * 0.5, nn[0], nn[1], nn[2], [1, 1, 1], 5, t, 0.55 + 0.45 * t, sd < 0 ? 0 : 1, t);
      }
    }
    for (let k = 0; k < S; k++) { const a0 = base + k * 2; B.quad(a0, a0 + 1, a0 + 3, a0 + 2); }
  }
  const g = B.geometry(); g.computeBoundingSphere(); return g;
}
// grass tuft: 3 crossed cards, 2 segments each to bend in the wind
export function grassGeometry() {
  const B = new Builder();
  for (let q = 0; q < 3; q++) {
    const a = q * Math.PI / 3 + 0.3, dx = Math.cos(a) * 0.32, dz = Math.sin(a) * 0.32, base = B.p.length / 3;
    for (let k = 0; k <= 2; k++) { const t = k / 2, lean = 0.06 * t * t;
      B.v(-dx + lean, t * 0.5, -dz, 0, 1, 0, [1, 1, 1], 6, t * t, 0.5 + 0.5 * t, 0, t);
      B.v(dx + lean, t * 0.5, dz, 0, 1, 0, [1, 1, 1], 6, t * t, 0.5 + 0.5 * t, 1, t); }
    for (let k = 0; k < 2; k++) { const a0 = base + k * 2; B.quad(a0, a0 + 1, a0 + 3, a0 + 2); }
  }
  const g = B.geometry(); g.computeBoundingSphere(); return g;
}
// flower: thin stem + flower head (tilted card) — color per instance
export function flowerGeometry() {
  const B = new Builder(), st = [0.25, 0.42, 0.15];
  const b0 = B.p.length / 3;
  B.v(-0.008, 0, 0, 0, 0, 1, st, 7, 0, 0.6, 0.5, 0); B.v(0.008, 0, 0, 0, 0, 1, st, 7, 0, 0.6, 0.5, 0);
  B.v(0.006, 0.66, 0, 0, 0, 1, st, 7, 1, 1, 0.5, 0); B.v(-0.006, 0.66, 0, 0, 0, 1, st, 7, 1, 1, 0.5, 0);
  B.quad(b0, b0 + 1, b0 + 2, b0 + 3);
  const h = 0.14, y = 0.67, b1 = B.p.length / 3, tl = 0.45; // flower head tilted forward
  B.v(-h, y - h * tl, -h, 0, 1, 0, [1, 1, 1], 8, 1, 1, 0, 0); B.v(h, y - h * tl, -h, 0, 1, 0, [1, 1, 1], 8, 1, 1, 1, 0);
  B.v(h, y + h * tl, h, 0, 1, 0, [1, 1, 1], 8, 1, 1, 1, 1); B.v(-h, y + h * tl, h, 0, 1, 0, [1, 1, 1], 8, 1, 1, 0, 1);
  B.quad(b1, b1 + 1, b1 + 2, b1 + 3);
  const g = B.geometry(); g.computeBoundingSphere(); return g;
}
// sun shaft card (instanced): long axis along the sun direction, rotated about that axis to always face the camera (in the shader)
export function shaftGeometry() {
  const g = new THREE.BufferGeometry();
  const p = [], uv = [], idx = [], S = 6;
  for (let k = 0; k <= S; k++) { const t = k / S; p.push(0, 0, 0, 0, 0, 0); uv.push(0, t, 1, t); }
  for (let k = 0; k < S; k++) { const a = k * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}
