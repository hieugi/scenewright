// Seven-spot ladybug built in code via "model as mold" (scenewright-models model-guided.md, "measurements only" form): no model or
// texture files are loaded. Only MEASUREMENTS are taken from the user's model (model units, 1 unit ≈ 2.2 mm; Z up, head toward +Y):
// - elytra: top-view outline (superellipse, half-width 1.17, blunt front at y = 1.30, tip y = −1.43), dorsal ridge and lower edge
//   (zTop / zEdge tables), near-elliptical cross-section (measured at y ≈ 0: z(|x|) = 1.65 / 1.60 / 1.47 / 1.27 / 0.99 / 0.72);
// - pronotum: half-width and height tables by y (1.02 → 1.83); head: bounding box (±0.32; 1.38 → 1.94; 0.38 → 0.86);
// - hindwings: leading / trailing edge along the span (12 points), span 3.6 per side; bases of the three leg pairs and the antennae.
// Color, spots, materials (lacquer-like glossy clearcoat, glossy black, amber wing membrane) generated in code (scenewright-materials, code only).
// Flight pose from observing the real insect (SCENE-BRIEF 8.3): elytra opened and raised ~35°, spread; hindwings beat ~80 Hz, drawn as a BLUR FAN
// computed analytically (time distribution of a sinusoidal beat angle = arcsine distribution), not drawn per beat ⇒ no aliasing, no
// flicker, and a pure function of t (__renderAt is repeatable).
import * as THREE from 'three';
import { COMMON } from './shaders.js';
import { WING_HZ } from './flight.js';

export const BUG_UNIT = 0.0022;                // m per model unit (body length 3.37 units ≈ 7.4 mm)
const C0 = [0, 0.2, 0.85];                      // body center (model units) ⇒ group origin
// model (x right, y head, z back) → three local (x left, y back, z head)
const toL = (x, y, z) => [-(x - C0[0]), z - C0[2], y - C0[1]];

// ---------- measurements taken from the model
const ELY_TOP = [[1.30, 1.30], [1.03, 1.41], [0.64, 1.56], [0.25, 1.63], [-0.15, 1.645], [-0.54, 1.56], [-0.94, 1.38], [-1.13, 1.21], [-1.30, 0.98], [-1.43, 0.66]];
const ELY_EDGE = [[1.30, 0.47], [1.03, 0.43], [0.64, 0.37], [0.25, 0.33], [-0.15, 0.31], [-0.54, 0.28], [-0.94, 0.25], [-1.13, 0.27], [-1.30, 0.36], [-1.43, 0.6]];
const PRO_W = [[1.02, 0.60], [1.15, 0.68], [1.35, 0.72], [1.55, 0.68], [1.70, 0.56], [1.83, 0.36]];
const PRO_TOP = [[1.02, 1.24], [1.20, 1.22], [1.40, 1.15], [1.60, 1.04], [1.75, 0.94], [1.83, 0.86]];
// right hindwing: [x span, y trailing edge, y leading edge]
const WING = [[0.15, -0.14, 1.17], [0.45, -0.38, 0.98], [0.76, -0.57, 0.82], [1.06, -0.78, 0.61], [1.36, -0.96, 0.39], [1.66, -1.10, 0.14], [1.97, -1.22, 0.03], [2.27, -1.34, -0.20], [2.57, -1.47, -0.33], [2.87, -1.59, -0.70], [3.18, -1.68, -0.92], [3.48, -1.75, -1.14], [3.62, -1.52, -1.38]];
const lerpT = (T, y) => { // table [y, v] with y descending
  if (y >= T[0][0]) return T[0][1]; if (y <= T[T.length - 1][0]) return T[T.length - 1][1];
  for (let i = 0; i < T.length - 1; i++) { const [a, va] = T[i], [b, vb] = T[i + 1]; if (y <= a && y >= b) { const u = (a - y) / (a - b), s = u * u * (3 - 2 * u); return va + (vb - va) * (0.5 * u + 0.5 * s); } }
  return T[0][1];
};
const lerpA = (T, y) => { // table [y, v] with y ascending
  if (y <= T[0][0]) return T[0][1]; if (y >= T[T.length - 1][0]) return T[T.length - 1][1];
  for (let i = 0; i < T.length - 1; i++) { const [a, va] = T[i], [b, vb] = T[i + 1]; if (y >= a && y <= b) { const u = (y - a) / (b - a); return va + (vb - va) * u; } }
  return T[0][1];
};
function elyHalfW(y) { // top-view outline: superellipse, blunt front (n 3.5), tapered rear (n 2.2)
  const yc = -0.05, front = y >= yc, a = front ? 1.6 : 1.38, n = front ? 3.5 : 2.2;
  const u = Math.min(1, Math.abs(y - yc) / a);
  return 1.17 * Math.pow(Math.max(0, 1 - Math.pow(u, n)), 1 / n);
}
// 7 spots (center on the closed elytra surface, radius): 1 basal spot split at the suture + 3 spots per side (front, large middle near the edge, rear)
// positions measured on renders of the model (top and side views): front near the edge, large middle near the back, rear near the edge
const SPOT_UV = [[0.06, 0.0, 0.32], [0.28, 0.86, 0.26], [0.57, 0.42, 0.32], [0.86, 0.78, 0.24]]; // [t along from the base, s across 0 suture → 1 edge, r]

// ---------- mesh building
class B {
  constructor() { this.p = []; this.n = []; this.r = []; this.g = []; this.a = []; this.i = []; }
  v(pl, nl, rest, reg, ao) { this.p.push(...pl); this.n.push(...nl); this.r.push(...rest); this.g.push(reg); this.a.push(ao); return this.p.length / 3 - 1; }
  geo() {
    // front faces outward: flip any triangle whose geometric normal opposes the vertex normal
    const P = this.p, Nn = this.n, I = this.i;
    for (let k = 0; k < I.length; k += 3) {
      const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], fn = cross(e1, e2);
      const sn = [Nn[a] + Nn[b] + Nn[c], Nn[a + 1] + Nn[b + 1] + Nn[c + 1], Nn[a + 2] + Nn[b + 2] + Nn[c + 2]];
      if (fn[0] * sn[0] + fn[1] * sn[1] + fn[2] * sn[2] < 0) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aRest', new THREE.Float32BufferAttribute(this.r, 3)); g.setAttribute('aReg', new THREE.Float32BufferAttribute(this.g, 1));
    g.setAttribute('aAO', new THREE.Float32BufferAttribute(this.a, 1)); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
// rigid transform (3×3 matrix + translation) in the model frame
function rotM(ax, ang) { const [x, y, z] = nrm(ax), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; }
const mulM = (A, Bm) => { const R = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R.push(A[r * 3] * Bm[c] + A[r * 3 + 1] * Bm[3 + c] + A[r * 3 + 2] * Bm[6 + c]); return R; };
const apM = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];

// parametric surface (u, v) → model-frame point; normals by finite differences, turned outward using a hint point; xform = {M, piv} (optional)
function surface(Bd, nu, nv, fn, reg, aoFn, inside, xform) {
  const base = Bd.p.length / 3, e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = fn(u, v);
    const du = sub(fn(Math.min(1, u + e), v), fn(Math.max(0, u - e), v)), dv = sub(fn(u, Math.min(1, v + e)), fn(u, Math.max(0, v - e)));
    let n = nrm(cross(du, dv)); const o = sub(p, inside); if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) n = [-n[0], -n[1], -n[2]];
    if (Math.hypot(...cross(du, dv)) < 1e-9) n = nrm(o);
    let q = p, m = n;
    if (xform) { q = apM(xform.M, sub(p, xform.piv)); q = [q[0] + xform.piv[0], q[1] + xform.piv[1], q[2] + xform.piv[2]]; m = apM(xform.M, n); }
    Bd.v(toL(...q), [-m[0], m[2], m[1]], p, reg, aoFn ? aoFn(u, v, p) : 1);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + nu + 1; Bd.i.push(a, b, a + 1, a + 1, b, b + 1); }
}
// elipxoit
function ellipsoid(Bd, c, r, reg, nu = 18, nv = 12, aoFn = null, tilt = 0) {
  const M = rotM([1, 0, 0], tilt);
  surface(Bd, nu, nv, (u, v) => { const a = u * Math.PI * 2, b = (v - 0.5) * Math.PI; const q = apM(M, [Math.cos(a) * Math.cos(b) * r[0], Math.sin(a) * Math.cos(b) * r[1], Math.sin(b) * r[2]]); return [c[0] + q[0], c[1] + q[1], c[2] + q[2]]; }, reg, aoFn, c);
}
// tube through joints (legs, antennae), radius per joint
function tubeChain(Bd, pts, rad, reg, seg = 6) {
  const N = pts.length, sub2 = 3, P = [], R = [];
  for (let k = 0; k < N - 1; k++) for (let s = 0; s < sub2; s++) { const u = s / sub2; P.push(pts[k].map((v, i) => v + (pts[k + 1][i] - v) * u)); R.push(rad[k] + (rad[k + 1] - rad[k]) * u * (1 + 0.25 * Math.sin(u * Math.PI))); }
  P.push(pts[N - 1]); R.push(rad[N - 1] * 0.6);
  const base = Bd.p.length / 3;
  for (let k = 0; k < P.length; k++) {
    const t = nrm(sub(P[Math.min(P.length - 1, k + 1)], P[Math.max(0, k - 1)]));
    const a = nrm(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), b = cross(t, a);
    for (let i = 0; i <= seg; i++) {
      const ang = i / seg * Math.PI * 2, n = [a[0] * Math.cos(ang) + b[0] * Math.sin(ang), a[1] * Math.cos(ang) + b[1] * Math.sin(ang), a[2] * Math.cos(ang) + b[2] * Math.sin(ang)];
      const p = [P[k][0] + n[0] * R[k], P[k][1] + n[1] * R[k], P[k][2] + n[2] * R[k]];
      Bd.v(toL(...p), [-n[0], n[2], n[1]], p, reg, 0.85 + 0.15 * n[2]);
    }
  }
  for (let k = 0; k < P.length - 1; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; Bd.i.push(a, b, a + 1, a + 1, b, b + 1); }
}

// elytron (side sd = +1 right, −1 left): domed surface + edge lip curled inward
function elytron(sd, u, v) {
  const y = 1.30 - u * 2.73, w = elyHalfW(y) * (1 - 0.02 * v), zt = lerpT(ELY_TOP, y), ze = lerpT(ELY_EDGE, y);
  const PH = Math.PI / 2, LIP = 0.55, ph = v * (PH + LIP);
  let x, z;
  if (ph <= PH) { x = w * Math.pow(Math.sin(ph), 0.95); z = ze + (zt - ze) * Math.cos(ph); }
  else { const k = (ph - PH) / LIP; x = w * (1 - 0.13 * k); z = ze - 0.07 * Math.sin(k * PH); }
  return [sd * (x + 0.004), y, z];
}
export function spotCenters() { // centers of the 7 spots in the model frame (elytra closed), so the shader paints spots by 3D distance
  const out = [];
  for (const [t, s, r] of SPOT_UV) for (const sd of s === 0 ? [1] : [1, -1]) {
    const v = s * (Math.PI / 2) / (Math.PI / 2 + 0.55), p = elytron(sd, t, v); out.push([s === 0 ? 0 : p[0], p[1], p[2], r]);
  }
  return out;
}

// elytra opening angle: open 0 = closed (as in the model), 1 = flight pose
function elytraXform(sd, open) {
  const piv = [sd * 0.12, 1.22, 1.28];
  const roll = rotM([0, 1, 0], -sd * 1.95 * open), pitch = rotM([1, 0, 0], -0.2 * open), spread = rotM([0, 0, 1], sd * 0.22 * open); // round 3: elytra raised into a V (critic: spread flat like "ears"), exposing the middle of the back ⇒ from above-behind the pronotum and head show
  return { M: mulM(spread, mulM(pitch, roll)), piv };
}

export function buildBugGeometry(open = 1) {
  const Bd = new B();
  // elytra (region 0; inner face shaded differently in the shader)
  for (const sd of [1, -1]) surface(Bd, 34, 22, (u, v) => elytron(sd, u, v), 0, (u, v) => 0.8 + 0.2 * Math.min(1, (1 - v) * 1.4), [sd * 0.2, 0.0, 0.25], open > 0 ? elytraXform(sd, open) : null);
  // pronotum (region 1): black, white patch at the front corner
  surface(Bd, 18, 20, (u, v) => {
    const y = 1.02 + u * 0.81, w = lerpA(PRO_W, y), zt = lerpA(PRO_TOP, y), ze = 0.52 + 0.04 * u, ph = (v - 0.5) * Math.PI * 1.08;
    const s = Math.sin(ph), c = Math.max(0, Math.cos(ph));
    return [w * Math.sign(s) * Math.pow(Math.abs(s), 0.9), y, ze + (zt - ze) * Math.pow(c, 0.85) - (Math.abs(ph) > Math.PI / 2 ? 0.05 : 0)];
  }, 1, null, [0, 1.4, 0.4]);
  // head (region 2), eyes (region 3)
  ellipsoid(Bd, [0, 1.76, 0.62], [0.3, 0.2, 0.21], 2, 16, 10, null, -0.35);
  for (const sd of [1, -1]) ellipsoid(Bd, [sd * 0.235, 1.83, 0.64], [0.085, 0.1, 0.11], 3, 10, 8);
  // underside of thorax, abdomen (region 4): black segmented abdomen, exposed when the elytra open
  ellipsoid(Bd, [0, 0.95, 0.52], [0.62, 0.5, 0.3], 4, 16, 10);
  ellipsoid(Bd, [0, -0.05, 0.6], [0.76, 0.88, 0.24], 4, 22, 12, (u, v, p) => 0.55 + 0.45 * Math.min(1, Math.max(0, (p[2] - 0.35) / 0.5)), 0.08);
  // legs (region 1) in flight pose: tucked close to the body, hanging slightly
  const legs = [[[0.22, 1.25, 0.42], [0.58, 1.36, 0.2], [0.6, 1.62, 0.04], [0.56, 1.76, 0.0]],
    [[0.34, 0.75, 0.38], [0.74, 0.72, 0.16], [0.76, 0.42, -0.02], [0.72, 0.28, -0.06]],
    [[0.4, 0.15, 0.4], [0.78, 0.04, 0.2], [0.74, -0.3, 0.02], [0.68, -0.46, -0.02]]]; // legs tucked under the belly in flight, thick segments
  for (const L of legs) for (const sd of [1, -1]) tubeChain(Bd, L.map((p) => [p[0] * sd, p[1], p[2]]), [0.1, 0.085, 0.065, 0.045], 1);
  // antennae: short, clubbed tips
  for (const sd of [1, -1]) tubeChain(Bd, [[sd * 0.14, 1.93, 0.66], [sd * 0.22, 2.04, 0.66], [sd * 0.26, 2.1, 0.64], [sd * 0.28, 2.14, 0.63]], [0.022, 0.02, 0.04, 0.035], 1, 5);
  return Bd.geo();
}

// ---------- hindwing blur fan
// Beat-plane frame (model frame): wing hinge H, mid-beat span axis Sm, forward sweep direction Fw. Beat angle θ(t) = θ0 + A·sin(2π·80·t);
// a point at polar coords (ρ, α) in the plane is covered by the membrane when α − αL(ρ) ≤ θ ≤ α − αT(ρ) ⇒ covered time fraction
// C = F(α − αT) − F(α − αL), where F is the distribution function of θ (arcsine). Computed analytically per pixel.
// Beat frequency WING_HZ (82.41 Hz, above the frame rate) does not show as individual beats: one 1/60 s frame holds ~1.4 beats ⇒ the correct image is
// the average distribution over the whole beat (a fan), phase-independent ⇒ no flicker. The wing sound uses the same WING_HZ (audio.js).
export const FAN_HZ = WING_HZ;
// round 3: beat plane close to the back plane (body pitched 30° ⇒ tilted ~30° from horizontal) ⇒ from above-behind both fans clearly stick out on either
// side (round 2 set it at 50°: from behind only the fan edge was visible)
const FAN_NR = 24, HINGE = [0.3, 0.78, 1.05], FW0 = [0, 1, 0.05];
function wingEdges() {
  // model wing outline around the hinge (0.1; 0.45), rotated so the hinge→tip axis is at angle 0
  const hx = 0.1, hy = 0.45, tipA = Math.atan2(-1.45 - hy, 3.62 - hx);
  const poly = [...WING.map((w) => [w[0], w[2]]), ...WING.slice().reverse().map((w) => [w[0], w[1]])].map(([x, y]) => { const dx = x - hx, dy = y - hy, c = Math.cos(-tipA), s = Math.sin(-tipA); return [dx * c - dy * s, dx * s + dy * c]; });
  const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  let rmax = 0; for (const [x, y] of poly) rmax = Math.max(rmax, Math.hypot(x, y));
  const aT = [], aL = [];
  for (let k = 0; k < FAN_NR; k++) {
    const r = 0.05 + (rmax - 0.05) * k / (FAN_NR - 1); let lo = 9, hi = -9;
    for (let a = -1.4; a <= 1.4; a += 0.004) if (inside(r * Math.cos(a), r * Math.sin(a))) { lo = Math.min(lo, a); hi = Math.max(hi, a); }
    if (lo > hi) { lo = hi = 0; }
    aT.push(lo); aL.push(hi); // trailing edge (negative), leading edge (positive): leading = forward sweep direction
  }
  return { aT, aL, rmax };
}
export function buildFan() {
  const E = wingEdges(), Bd = { p: [], s: [], i: [] };
  const th0 = 0.26, A = 1.22, aMin = th0 - A + Math.min(...E.aT) - 0.06, aMax = th0 + A + Math.max(...E.aL) + 0.06;
  const NA = 40, NRr = 14;
  for (const sd of [1, -1]) {
    const Sm = nrm([sd * 1, 0, 0.32]), Fw0 = FW0;
    const d = Fw0[0] * Sm[0] + Fw0[1] * Sm[1] + Fw0[2] * Sm[2], Fw = nrm([Fw0[0] - d * Sm[0], Fw0[1] - d * Sm[1], Fw0[2] - d * Sm[2]]);
    const H = [sd * HINGE[0], HINGE[1], HINGE[2]], base = Bd.p.length / 3;
    for (let j = 0; j <= NRr; j++) for (let i = 0; i <= NA; i++) {
      const r = 0.02 + (E.rmax + 0.05) * j / NRr, a = aMin + (aMax - aMin) * i / NA;
      const ps = r * Math.cos(a), pf = r * Math.sin(a);
      const p = [H[0] + Sm[0] * ps + Fw[0] * pf, H[1] + Sm[1] * ps + Fw[1] * pf, H[2] + Sm[2] * ps + Fw[2] * pf];
      Bd.p.push(...toL(...p)); Bd.s.push(ps, pf, sd);
    }
    for (let j = 0; j < NRr; j++) for (let i = 0; i < NA; i++) { const a = base + j * (NA + 1) + i, b = a + NA + 1; Bd.i.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Bd.p, 3)); g.setAttribute('aSP', new THREE.Float32BufferAttribute(Bd.s, 3)); g.setIndex(Bd.i); g.computeBoundingSphere();
  // beat-plane normal (local) per side
  const nl = (sd) => { const Sm = nrm([sd, 0, 0.32]), Fw = FW0; const n = nrm(cross(Sm, Fw)); return new THREE.Vector3(-n[0], n[2], n[1]); };
  return { geo: g, edges: E, th0, A, nR: nl(1), nL: nl(-1) };
}

// ---------- materials
// Physical constants (scenewright-materials physical-values / layered.md §2): clearcoat F0 0.04 (IOR 1.5), roughness 0.1 (lacquer gloss but
// highlight still slightly soft; lesson from "tomato too glossy" at 0.05); red-orange linear albedo ~(0.62; 0.05; 0.012); glossy black albedo 0.02,
// roughness 0.22. Reflection environment generated from scene colors: sky + haze glow (same hazeCol as the scene), forest canopy with bright gaps placed by
// the bug's real position (gaps drift past while flying), ground below.
const BUG_COMMON = /* glsl */`
uniform float uBugVis, uCover, uOpenSky, uGrey;
uniform vec3 uBugWP;
vec3 skyRad(vec3 v) {
  float mu = dot(v, uSunDir);
  vec3 zen = mix(vec3(0.2, 0.33, 0.5), vec3(0.45, 0.5, 0.48), smoothstep(-0.2, 1.0, mu));
  vec3 c = mix(hazeCol(v), zen, smoothstep(0.02, 0.55, v.y));
  return c + uHazeSun * (0.35 * pow(max(mu, 0.0), 6.0) + 1.2 * pow(max(mu, 0.0), 60.0));
}
// environment along R, roughness rough (0 mirror … 1 diffuse)
vec3 envCol(vec3 R, float rough) {
  if (uGrey > 0.5) return mix(vec3(0.62, 0.62, 0.66), vec3(0.85, 0.85, 0.9), smoothstep(-0.3, 0.6, R.y)) * mix(1.0, 0.8, rough);
  float up = smoothstep(-0.06, 0.1, R.y);
  vec3 sky = skyRad(normalize(vec3(R.x, max(R.y, 0.02), R.z)));
  // canopy: canopy plane ~14 m above the bug; bright gaps sampled where the reflected ray hits the canopy
  vec2 hit = uBugWP.xz + R.xz / max(R.y, 0.12) * 12.0;
  float g = texture2D(uNoise, hit / 32.0).r * 0.65 + texture2D(uNoise, hit / 8.0).g * 0.35;
  float gap = mix(smoothstep(0.5, 0.62, g), g, rough);
  vec3 canopy = vec3(0.03, 0.055, 0.03) + hazeCol(R) * 0.1;
  vec3 upper = mix(sky, mix(canopy, sky * 1.1, gap), uCover * smoothstep(0.05, 0.3, R.y));
  vec3 ground = vec3(0.07, 0.09, 0.04) * (0.6 + 0.8 * uOpenSky) + uSunCol * vec3(0.03, 0.035, 0.015) * uBugVis;
  vec3 c = mix(ground, upper, up);
  return mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * 0.9 + c * 0.1, rough * 0.35);
}
float D_GGX(float nh, float a2) { float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
float V_SmithJ(float nl, float nv, float a2) { float gv = nl * sqrt(nv * nv * (1.0 - a2) + a2), gl = nv * sqrt(nl * nl * (1.0 - a2) + a2); return 0.5 / max(gv + gl, 1e-4); }
float F_Sch(float c, float f0) { return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }
// clearcoat: sun highlight (GGX) + environment; roughness increases with screen-space normal variation (avoids sparkling small highlights)
vec3 glossy(vec3 N, vec3 V, float rough, float f0, float vis) {
  vec3 dn = fwidth(N); float a = rough * rough; float a2 = clamp(a * a + min(2.0 * dot(dn, dn), 0.25), 2e-4, 1.0);
  vec3 L = uSunDir, H = normalize(L + V);
  float nl = max(dot(N, L), 0.0), nv = max(dot(N, V), 1e-3), nh = max(dot(N, H), 0.0);
  float spec = D_GGX(nh, a2) * V_SmithJ(nl, nv, a2) * F_Sch(max(dot(V, H), 0.0), f0) * nl * 3.14159;
  vec3 R = reflect(-V, N);
  return uSunCol * min(spec, 60.0) * vis + envCol(R, sqrt(sqrt(a2))) * F_Sch(nv, f0);
}
`;
export function bugMaterial(U) {
  const spots = spotCenters().map((s) => new THREE.Vector4(...s));
  const vs = /* glsl */`
  attribute vec3 aRest; attribute float aReg, aAO;
  varying vec3 vWP, vN, vRest; varying float vReg, vAO;
  void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vRest = aRest; vReg = aReg; vAO = aAO; gl_Position = projectionMatrix * viewMatrix * wp; }`;
  const fs = /* glsl */`${COMMON}${BUG_COMMON}
  uniform vec4 uSpots[7];
  varying vec3 vWP, vN, vRest; varying float vReg, vAO;
  float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  void main() {
    vec3 N = normalize(vN); bool inner = !gl_FrontFacing; if (inner) N = -N;
    vec3 V = normalize(uCamPos - vWP);
    vec3 P = vRest; float reg = vReg;
    vec3 alb; float rough, f0 = 0.04, coat = 0.0;
    float vis = uBugVis;
    if (reg < 0.5) { // elytra: red-orange, 7 black spots with slightly rough edges, clearcoat
      float sp = 1.0;
      for (int i = 0; i < 7; i++) { float d = length(P - uSpots[i].xyz) / uSpots[i].w; d += (vn3(P * 9.0 + float(i) * 3.1) - 0.5) * 0.16; sp = min(sp, smoothstep(0.8, 1.02, d)); }
      vec3 red = vec3(0.78, 0.15, 0.035) * (0.92 + 0.16 * vn3(P * 3.0));
      red = mix(red, vec3(0.8, 0.22, 0.05), smoothstep(0.55, 1.15, abs(P.x)) * 0.5); // edges shift orange
      red *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.03, abs(P.x)));
      alb = mix(vec3(0.012, 0.01, 0.01), red, sp);
      rough = 0.32; coat = 1.0;
      if (inner) { alb = vec3(0.28, 0.09, 0.04); coat = 0.0; rough = 0.55; }
    } else if (reg < 1.5) { // pronotum, legs, antennae: glossy black; pronotum has a white patch at the front corner
      alb = vec3(0.02, 0.019, 0.018); rough = 0.24; f0 = 0.045;
      if (P.z > 0.5 && P.y > 1.0) {
        vec2 q = vec2(abs(P.x) - 0.5, P.y - 1.7) / vec2(0.13, 0.11); float w = length(q) + (vn3(P * 12.0) - 0.5) * 0.25;
        vec2 q2 = vec2(abs(P.x) - 0.17, P.y - 1.1) / vec2(0.07, 0.06); float w2 = length(q2);
        alb = mix(vec3(0.78, 0.76, 0.68), alb, smoothstep(0.85, 1.0, min(w, w2)));
      }
    } else if (reg < 2.5) { // head: black, two white spots on the forehead
      alb = vec3(0.02); rough = 0.26; f0 = 0.045;
      float w = length(vec2(abs(P.x) - 0.13, P.y - 1.9) / vec2(0.07, 0.05)); alb = mix(vec3(0.75, 0.73, 0.66), alb, smoothstep(0.8, 1.0, w));
    } else if (reg < 3.5) { alb = vec3(0.012); rough = 0.12; f0 = 0.05; } // eyes
    else { // abdomen, underside of thorax: black-brown, abdominal segments
      float seg = abs(fract(P.y * 3.2) - 0.5); alb = vec3(0.018, 0.017, 0.016) * (0.85 + 0.3 * smoothstep(0.05, 0.25, seg)); rough = 0.35; // black abdomen (real ladybug), faint segments
    }
    alb = mix(alb, vec3(0.45), uClay); coat *= 1.0 - uClay;
    // diffuse: same sun and sky / ground light as the scene
    float nl = max(dot(N, uSunDir), 0.0);
    vec3 amb = mix(uGndAmb * 1.3, uSkyAmb * 1.5, N.y * 0.5 + 0.5) * mix(0.75, 1.0, uOpenSky);
    if (uGrey > 0.5) amb = vec3(0.45);
    vec3 c = alb * (amb * vAO + uSunCol * nl * vis);
    // slight light transmission through the thin elytra when back-lit
    if (reg < 0.5 && !inner) c += alb * uSunCol * pow(max(dot(-V, uSunDir), 0.0), 3.0) * 0.25 * vis;
    float nv = max(dot(N, V), 0.0);
    if (coat > 0.5) {
      // red layer under the clearcoat: weak blurred specular; clearcoat: sharp. Lower-layer energy reduced by the clearcoat's Fresnel.
      float fc = F_Sch(nv, 0.04);
      c = c * (1.0 - fc) + glossy(N, V, rough, 0.02, vis) * 0.5 * (1.0 - fc);
      vec3 Nc = normalize(N + (vec3(vn3(P * 40.0), vn3(P * 40.0 + 7.0), vn3(P * 40.0 + 13.0)) - 0.5) * 0.012); // very slight ripple of the elytra surface
      c += glossy(Nc, V, 0.1, 0.04, vis);
    } else c += glossy(N, V, rough, f0, vis) * (inner ? 0.3 : 1.0);
    c *= mix(1.0, vAO, 0.5);
    gl_FragColor = vec4(c, 1.0);
  }`;
  return new THREE.ShaderMaterial({ uniforms: { ...U, uCamPos: { value: new THREE.Vector3() }, uSpots: { value: spots }, uBugVis: { value: 1 }, uCover: { value: 0.7 }, uOpenSky: { value: 0 }, uGrey: { value: 0 }, uBugWP: { value: new THREE.Vector3() } }, vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide });
}

export function fanMaterial(U, fan, bugMat) {
  const vs = /* glsl */`
  attribute vec3 aSP; uniform vec3 uNR, uNL; varying vec3 vSP, vWP, vNf;
  void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vSP = aSP; vNf = normalize(mat3(modelMatrix) * (aSP.z > 0.0 ? uNR : uNL)); gl_Position = projectionMatrix * viewMatrix * wp; }`;
  const fs = /* glsl */`${COMMON}${BUG_COMMON}
  uniform float uAT[${FAN_NR}], uAL[${FAN_NR}];
  uniform float uRMax, uTh0, uAmp, uAmpL, uAmpR, uStatic, uStaticTh;
  varying vec3 vSP, vWP, vNf;
  float edgeAt(float r, bool lead) { float x = clamp((r - 0.05) / (uRMax - 0.05), 0.0, 1.0) * ${(FAN_NR - 1).toFixed(1)}; int i = int(floor(x)); int j = min(i + 1, ${FAN_NR - 1}); float f = x - float(i);
    return lead ? mix(uAL[i], uAL[j], f) : mix(uAT[i], uAT[j], f); }
  float cdf(float x, float A) { return 0.5 + asin(clamp((x - uTh0) / A, -1.0, 1.0)) / 3.14159265; }
  void main() {
    float r = length(vSP.xy), a = atan(vSP.y, vSP.x);
    if (r > uRMax) discard;
    float aT = edgeAt(r, false), aL = edgeAt(r, true);
    float A = uAmp * (vSP.z > 0.0 ? uAmpR : uAmpL);
    float cov, costa;
    if (uStatic > 0.5) { // still wings (for comparing with the model)
      float x = a - uStaticTh; cov = smoothstep(aT - 0.01, aT + 0.01, x) * (1.0 - smoothstep(aL - 0.01, aL + 0.01, x));
      costa = cov * (1.0 - smoothstep(0.0, 0.05 / max(r, 0.2), aL - x)); cov = max(cov, costa);
    } else {
      cov = cdf(a - aT, A) - cdf(a - aL, A);
      // veins blurred by time density (stronger at both ends of the beat, where the wing reverses): leading-edge vein + 2 faint longitudinal veins in the membrane
      costa = 0.0;
      for (int k = 0; k < 3; k++) {
        float off = k == 0 ? 0.0 : (k == 1 ? 0.3 : 0.6) * (aL - aT), w = k == 0 ? 0.05 : 0.022;
        float x = (a - aL + off - uTh0) / A; float pdf = 1.0 / (3.14159 * sqrt(max(1.0 - x * x, 0.02)));
        costa += clamp(pdf * w / max(r, 0.25) / A, 0.0, 0.6) * step(abs(x), 1.0) * (k == 0 ? 1.0 : 0.7);
      }
    }
    if (cov < 0.004 && costa < 0.004) discard;
    vec3 Nf = normalize(vNf);
    vec3 V = normalize(uCamPos - vWP); if (dot(Nf, V) < 0.0) Nf = -Nf;
    // thin pale amber membrane, dark veins; warm transmission when back-lit
    vec3 mem = mix(vec3(0.55, 0.42, 0.26), vec3(0.16, 0.09, 0.04), clamp(costa * 1.5, 0.0, 1.0)); // pale translucent amber membrane, dark brown veins
    float nl = abs(dot(Nf, uSunDir)), back = pow(max(dot(-V, uSunDir), 0.0), 2.0);
    vec3 amb = mix(uGndAmb, uSkyAmb, Nf.y * 0.5 + 0.5) * 1.4; if (uGrey > 0.5) amb = vec3(0.5);
    vec3 col = mem * (amb + uSunCol * uBugVis * (0.35 * nl + 0.75 * back + 0.15)); // facing / against the sun ⇒ warm glow (transmission), moderate
    col += envCol(reflect(-V, Nf), 0.3) * F_Sch(max(dot(Nf, V), 0.0), 0.04) * 0.6;
    float alpha = clamp(0.72 * (1.0 - pow(1.0 - 0.6, cov * 1.8)) + costa * 0.6, 0.0, 0.78) * (1.0 - smoothstep(uRMax - 0.12, uRMax, r));
    col = mix(col, vec3(0.6), uClay);
    gl_FragColor = vec4(col, alpha);
  }`;
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uAT: { value: fan.edges.aT }, uAL: { value: fan.edges.aL }, uRMax: { value: fan.edges.rmax }, uTh0: { value: fan.th0 }, uAmp: { value: fan.A }, uAmpL: { value: 1 }, uAmpR: { value: 1 },
      uStatic: { value: 0 }, uStaticTh: { value: -0.5 }, uNR: { value: fan.nR }, uNL: { value: fan.nL },
      uCamPos: bugMat.uniforms.uCamPos, uBugVis: bugMat.uniforms.uBugVis, uCover: bugMat.uniforms.uCover, uOpenSky: bugMat.uniforms.uOpenSky, uGrey: bugMat.uniforms.uGrey, uBugWP: bugMat.uniforms.uBugWP },
    vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

// ladybug group: body (1 draw call) + wing fans (1 draw call). Group unit = meters; body pitch set in main from the flight pose.
export function buildBug(G, { open = 1 } = {}) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const mat = bugMaterial(G.U);
  const mesh = new THREE.Mesh(buildBugGeometry(open), mat); mesh.frustumCulled = false;
  const fan = buildFan(), fmat = fanMaterial(G.U, fan, mat);
  const fanMesh = new THREE.Mesh(fan.geo, fmat); fanMesh.frustumCulled = false; fanMesh.renderOrder = 3;
  body.add(mesh, fanMesh); body.scale.setScalar(BUG_UNIT);
  return { root, body, mesh, fan: fanMesh, mat, fmat, tris: (mesh.geometry.index.count + fan.geo.index.count) / 3 };
}
