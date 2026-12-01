// The castaway, built in code at page load (no model file): signed distance fields -> surface nets -> one continuous
// mesh per part (body, left arm, right arm), skinned to a skeleton known by construction. Pure math, no Three.js, so
// Node can run and test it.
//
// Why an SDF and not tubes and spheres: primitives are blended with a smooth minimum (soft joints, no visible seams), and
// clothes are SHELLS of the body field (offset outward, cut at a ragged hem), so the result reads as one sculpted surface,
// like a voxel remesh in Blender. Every vertex is projected back onto the exact surface, its normal comes from the field
// gradient, its ambient occlusion from sampling the field along the normal, its skin weights from the distance to
// each bone's primitives (joints blend over ~2 cm), and its colour from region rules in metres.
//
// Frame L (same as the old impostor): metres, +Y up, +Z = the way the person faces (toward the fire, away from the
// camera), +X = the person's LEFT. Origin = ground under the front edge of the log seat (seat top 0.128 m at z -0.19).
// Rest pose = the seated pose (knees up, arms round the shins), so contact shapes are modelled in place. The arms are
// separate meshes because they leave the knees when warming the hands (a single blended surface would web them).

// ---------- small vector helpers (plain arrays)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- value noise (deterministic): a 64³ periodic lattice of random values, trilinear with smooth weights
const NT = 64, NTAB = new Float32Array(NT * NT * NT);
{ let h = 0x9e3779b9 | 0; for (let i = 0; i < NTAB.length; i++) { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15; NTAB[i] = (h >>> 0) / 4294967296; } }
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const x0 = xi & 63, x1 = (xi + 1) & 63, y0 = (yi & 63) * NT, y1 = ((yi + 1) & 63) * NT, z0 = (zi & 63) * NT * NT, z1 = ((zi + 1) & 63) * NT * NT;
  const a = NTAB[x0 + y0 + z0], b = NTAB[x1 + y0 + z0], c = NTAB[x0 + y1 + z0], d = NTAB[x1 + y1 + z0];
  const e = NTAB[x0 + y0 + z1], f = NTAB[x1 + y0 + z1], g = NTAB[x0 + y1 + z1], hh = NTAB[x1 + y1 + z1];
  const l0 = (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
  const l1 = (e + (f - e) * u) + ((g + (hh - g) * u) - (e + (f - e) * u)) * v;
  return l0 + (l1 - l0) * w; // 0..1
}
const fbm = (p, f) => (vnoise(p[0] * f, p[1] * f, p[2] * f) * 0.65 + vnoise(p[0] * f * 2.1 + 7, p[1] * f * 2.1, p[2] * f * 2.1) * 0.35);

// ---------- distance functions
function sdRoundCone(p, a, b, r1, r2) {      // exact (Inigo Quilez)
  const ba = sub(b, a), l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pa = sub(p, a), y = dot(pa, ba), z = y - l2;
  const xv = sub(mul(pa, l2), mul(ba, y)), x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
function sdEllipsoid(p, c, r, R) {           // bound (IQ); R = rows of a rotation (local axes in L) or null
  let q = sub(p, c);
  if (R) q = [dot(R[0], q), dot(R[1], q), dot(R[2], q)];
  const k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]);
  const k1 = Math.hypot(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r[0], r[1], r[2]);
}
const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// rotation rows from a forward axis and an up hint: rows = local x, y, z in L (y along `up`, z along `fwd` orthogonalised)
function frame(up, fwd) {
  const y = nrm(up), x = nrm(cross(y, fwd)), z = cross(x, y);
  return [x, y, z];
}
const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]]; // rows: tilt local y toward +z by a

// ---------- skeleton (rest = seated pose), joints in L
const J = {
  hips: [0, 0.25, -0.22], spine: [0, 0.33, -0.235], chest: [0, 0.47, -0.235], upperChest: [0, 0.59, -0.215],
  neck: [0, 0.712, -0.17], head: [0, 0.80, -0.125], headTop: [0, 1.0, -0.06],
};
const SIDE = {
  L: { s: 1, shoulder: [0.035, 0.675, -0.185], upperArm: [0.166, 0.646, -0.195], lowerArm: [0.285, 0.475, 0.07], hand: [0.07, 0.462, 0.315],
       upperLeg: [0.095, 0.24, -0.17], lowerLeg: [0.160, 0.50, 0.165], foot: [0.19, 0.085, 0.245], toe: [0.21, 0.022, 0.44] },
  R: { s: -1, shoulder: [-0.035, 0.675, -0.185], upperArm: [-0.166, 0.646, -0.195], lowerArm: [-0.28, 0.47, 0.06], hand: [-0.07, 0.44, 0.29],
       upperLeg: [-0.095, 0.24, -0.17], lowerLeg: [-0.17, 0.50, 0.16], foot: [-0.215, 0.085, 0.235], toe: [-0.25, 0.022, 0.425] },
};
// hand frames in the hug: fingers point across toward the other side, palms toward the shins (-Z), thumbs up
function handFrame(side) {
  const S = SIDE[side], f = nrm([-S.s, -0.18, 0.08]);
  let t = nrm(cross(f, [0, 0, -1])); if (t[1] < 0) t = mul(t, -1);   // thumb side: up for both hands
  let n = nrm(cross(f, t)); if (n[2] > 0) n = mul(n, -1);             // palm toward the shins
  return { f, n, t };
}

export function skeleton() {
  const bones = [];
  const B = (name, parent, pos) => bones.push({ name, parent, pos });
  B('hips', null, J.hips); B('spine', 'hips', J.spine); B('chest', 'spine', J.chest); B('upperChest', 'chest', J.upperChest);
  B('neck', 'upperChest', J.neck); B('head', 'neck', J.head);
  for (const sd of ['L', 'R']) {
    const S = SIDE[sd], nm = sd === 'L' ? 'left' : 'right', H = handFrame(sd);
    B(nm + 'Shoulder', 'upperChest', S.shoulder); B(nm + 'UpperArm', nm + 'Shoulder', S.upperArm);
    B(nm + 'LowerArm', nm + 'UpperArm', S.lowerArm); B(nm + 'Hand', nm + 'LowerArm', S.hand);
    const knuck = add(S.hand, mul(H.f, 0.088));
    B(nm + 'Fingers', nm + 'Hand', knuck); B(nm + 'FingerTips', nm + 'Fingers', add(knuck, mul(H.f, 0.045)));
    B(nm + 'Thumb', nm + 'Hand', add(add(S.hand, mul(H.f, 0.018)), mul(H.t, 0.02)));
    B(nm + 'UpperLeg', 'hips', S.upperLeg); B(nm + 'LowerLeg', nm + 'UpperLeg', S.lowerLeg); B(nm + 'Foot', nm + 'LowerLeg', S.foot);
  }
  return bones;
}
export const HAND_FRAMES = { L: handFrame('L'), R: handFrame('R') };
export const JOINTS = { ...J, L: SIDE.L, R: SIDE.R };

// ---------- primitives per part
// prim: { t: 'rc' | 'el', bone, k (blend with what came before), tags: Set of shell names it carries }
function rc(bone, a, b, r1, r2, k, tags = '') { return { t: 'rc', bone, a, b, r1, r2, k, tags }; }
function el(bone, c, r, R, k, tags = '') { return { t: 'el', bone, c, r, R, k, tags }; }
// hot path: scalar distance with per-primitive precomputed constants (no allocation)
function prep(P) {
  if (P.t === 'rc') {
    const bax = P.b[0] - P.a[0], bay = P.b[1] - P.a[1], baz = P.b[2] - P.a[2], l2 = bax * bax + bay * bay + baz * baz, rr = P.r1 - P.r2;
    P.q = { ax: P.a[0], ay: P.a[1], az: P.a[2], bax, bay, baz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, srr: Math.sign(rr) * rr * rr };
  } else {
    const R = P.R || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    P.q = { cx: P.c[0], cy: P.c[1], cz: P.c[2], R: R.flat(), i0: 1 / P.r[0], i1: 1 / P.r[1], i2: 1 / P.r[2],
      j0: 1 / (P.r[0] * P.r[0]), j1: 1 / (P.r[1] * P.r[1]), j2: 1 / (P.r[2] * P.r[2]), rmin: Math.min(...P.r) };
  }
  return P;
}
function primDs(P, x, y, z) {
  const q = P.q;
  if (P.t === 'rc') {
    const pax = x - q.ax, pay = y - q.ay, paz = z - q.az, yy = pax * q.bax + pay * q.bay + paz * q.baz, zz = yy - q.l2;
    const xvx = pax * q.l2 - q.bax * yy, xvy = pay * q.l2 - q.bay * yy, xvz = paz * q.l2 - q.baz * yy;
    const x2 = xvx * xvx + xvy * xvy + xvz * xvz, y2 = yy * yy * q.l2, z2 = zz * zz * q.l2, k = q.srr * x2;
    if (Math.sign(zz) * q.a2 * z2 > k) return Math.sqrt(x2 + z2) * q.il2 - P.r2;
    if (Math.sign(yy) * q.a2 * y2 < k) return Math.sqrt(x2 + y2) * q.il2 - P.r1;
    return (Math.sqrt(x2 * q.a2 * q.il2) + yy * q.rr) * q.il2 - P.r1;
  }
  const dx = x - q.cx, dy = y - q.cy, dz = z - q.cz, R = q.R;
  const lx = R[0] * dx + R[1] * dy + R[2] * dz, ly = R[3] * dx + R[4] * dy + R[5] * dz, lz = R[6] * dx + R[7] * dy + R[8] * dz;
  const k0 = Math.sqrt((lx * q.i0) ** 2 + (ly * q.i1) ** 2 + (lz * q.i2) ** 2), k1 = Math.sqrt((lx * q.j0) ** 2 + (ly * q.j1) ** 2 + (lz * q.j2) ** 2);
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -q.rmin;
}
function primD(P, p) { return primDs(P, p[0], p[1], p[2]); }
function primBound(P) {     // bounding sphere
  if (P.t === 'rc') { const c = lerp3(P.a, P.b, 0.5); return { c, r: len(sub(P.b, P.a)) / 2 + Math.max(P.r1, P.r2) }; }
  return { c: P.c, r: Math.max(...P.r) };
}

function bodyPrims() {
  const P = [];
  P.done = () => P.forEach(prep);
  const lean = rotX(0.30);                 // torso ellipsoids tilted forward (hunched over the knees)
  // pelvis and glutes (glutes sink a little into the log; the log hides it)
  P.push(el('hips', [0, 0.255, -0.235], [0.150, 0.105, 0.125], lean, 0, 'torso'));
  for (const s of [1, -1]) P.push(el('hips', [0.075 * s, 0.205, -0.27], [0.085, 0.075, 0.09], rotX(0.5), 0.05, 'torso'));
  // abdomen, chest, upper back, shoulders
  P.push(el('spine', [0, 0.385, -0.245], [0.136, 0.105, 0.115], lean, 0.07, 'torso'));
  P.push(el('chest', [0, 0.505, -0.232], [0.156, 0.12, 0.12], lean, 0.07, 'torso'));
  P.push(el('upperChest', [0, 0.60, -0.205], [0.152, 0.078, 0.106], rotX(0.42), 0.06, 'torso'));
  for (const s of [1, -1]) {
    P.push(el('chest', [0.075 * s, 0.56, -0.30], [0.065, 0.085, 0.035], rotX(0.5), 0.05, 'torso'));     // shoulder blades
    P.push(rc('upperChest', [0.03 * s, 0.712, -0.172], [0.13 * s, 0.645, -0.196], 0.034, 0.032, 0.06, 'torso')); // trapezius → shoulder
    P.push(el(s > 0 ? 'leftShoulder' : 'rightShoulder', [0.135 * s, 0.630, -0.19], [0.040, 0.042, 0.047], null, 0.05, 'torso')); // the shoulder's round form is the torso's (the arm's top hides inside it)
  }
  // neck and head (head built facing +Z; the head bone turns it)
  P.push(rc('neck', [0, 0.695, -0.18], [0, 0.835, -0.105], 0.057, 0.050, 0.05, 'neck'));
  P.push(el('head', [0, 0.902, -0.072], [0.076, 0.095, 0.100], rotX(-0.15), 0.035, 'hair'));            // cranium
  P.push(el('head', [0, 0.858, -0.022], [0.064, 0.068, 0.076], null, 0.04, 'head'));                            // face mass
  P.push(el('head', [0, 0.818, -0.012], [0.050, 0.034, 0.060], rotX(-0.35), 0.03, 'head'));                     // jaw / chin
  P.push(rc('head', [0, 0.890, 0.046], [0, 0.866, 0.060], 0.0075, 0.010, 0.012, 'head'));                       // nose
  for (const s of [1, -1]) {
    P.push(rc('head', [0.012 * s, 0.906, 0.052], [0.045 * s, 0.904, 0.040], 0.011, 0.009, 0.014, 'head'));      // brow ridge
    P.push(el('head', [0.077 * s, 0.883, -0.072], [0.011, 0.029, 0.019], rotX(-0.25), 0.008, 'head'));          // ears
    P.push(el('head', [0.040 * s, 0.836, 0.022], [0.026, 0.022, 0.03], null, 0.02, 'head'));                    // cheeks
  }
  // legs (trousers rolled to mid-shin; bare feet)
  for (const sd of ['L', 'R']) {
    const S = SIDE[sd], s = S.s, nm = sd === 'L' ? 'left' : 'right';
    P.push(rc(nm + 'UpperLeg', add(S.upperLeg, [0.005 * s, -0.01, -0.03]), S.lowerLeg, 0.088, 0.054, 0.05, 'leg'));
    P.push(el(nm + 'UpperLeg', lerp3(S.upperLeg, S.lowerLeg, 0.42), [0.072, 0.07, 0.15], frame([0, 1, 0], sub(S.lowerLeg, S.upperLeg)), 0.05, 'leg')); // thigh mass
    P.push(el(nm + 'LowerLeg', add(S.lowerLeg, [0, 0.008, 0.012]), [0.047, 0.05, 0.045], null, 0.03, 'leg')); // knee
    P.push(rc(nm + 'LowerLeg', S.lowerLeg, S.foot, 0.047, 0.032, 0.03, 'leg'));
    P.push(el(nm + 'LowerLeg', add(lerp3(S.lowerLeg, S.foot, 0.32), [0, 0, -0.035]), [0.045, 0.10, 0.04], null, 0.04, 'leg')); // calf
    const heel = add(S.foot, [0.0, -0.055, -0.04]);
    P.push(rc(nm + 'Foot', heel, add(S.toe, [-0.01 * s, 0.005, -0.02]), 0.034, 0.028, 0.03, 'foot'));
    P.push(el(nm + 'Foot', add(lerp3(S.foot, S.toe, 0.55), [0, -0.035, 0]), [0.045, 0.024, 0.075], frame([0, 1, 0], sub(S.toe, S.foot)), 0.03, 'foot'));
    P.push(rc(nm + 'Foot', add(S.foot, [0, -0.01, 0]), heel, 0.034, 0.032, 0.02, 'foot'));
  }
  return P;
}

function armPrims(sd) {
  const S = SIDE[sd], s = S.s, nm = sd === 'L' ? 'left' : 'right', H = handFrame(sd);
  const P = [];
  P.push(el(nm + 'UpperArm', lerp3(S.upperArm, S.lowerArm, 0.3), [0.042, 0.058, 0.044], null, 0, 'arm'));             // deltoid
  P.push(rc(nm + 'UpperArm', lerp3(S.upperArm, S.lowerArm, 0.05), S.lowerArm, 0.036, 0.037, 0.04, 'arm'));
  P.push(el(nm + 'UpperArm', lerp3(S.upperArm, S.lowerArm, 0.45), [0.047, 0.08, 0.045], frame(sub(S.lowerArm, S.upperArm), [0, 0, 1]), 0.04, 'arm')); // biceps / triceps
  P.push(rc(nm + 'LowerArm', S.lowerArm, S.hand, 0.041, 0.027, 0.03, 'arm'));
  P.push(el(nm + 'LowerArm', lerp3(S.lowerArm, S.hand, 0.28), [0.042, 0.08, 0.035], frame(sub(S.hand, S.lowerArm), [0, 1, 0]), 0.04, 'arm'));
  // hand: palm, four fingers in two segments, thumb (relaxed, slightly curled toward the palm)
  const palmC = add(S.hand, mul(H.f, 0.045));
  P.push(el(nm + 'Hand', palmC, [0.040, 0.050, 0.014], [H.t, H.f, H.n].map((r) => r), 0.015, 'arm'));
  const curl = (dir, k) => nrm(add(dir, mul(H.n, k)));
  for (let i = 0; i < 4; i++) {
    const off = (i - 1.5) * 0.0175 * -1, base = add(add(S.hand, mul(H.f, 0.085)), mul(H.t, off * 1.0 - 0.004));
    const L1 = [0.047, 0.050, 0.047, 0.037][i], L2 = [0.040, 0.044, 0.041, 0.032][i];
    const d1 = curl(H.f, 0.35), mid = add(base, mul(d1, L1));
    const d2 = curl(H.f, 1.0), tip = add(mid, mul(d2, L2));
    P.push(rc(nm + 'Fingers', base, mid, 0.0095, 0.0085, 0.008, 'arm'));
    P.push(rc(nm + 'FingerTips', mid, tip, 0.0085, 0.0072, 0.006, 'arm'));
  }
  const tb = add(add(S.hand, mul(H.f, 0.02)), mul(H.t, 0.022));
  const tdir = nrm(add(add(mul(H.f, 0.8), mul(H.t, 0.55)), mul(H.n, 0.35)));
  P.push(rc(nm + 'Thumb', tb, add(tb, mul(tdir, 0.065)), 0.013, 0.0095, 0.012, 'arm'));
  P._side = sd; P._s = s;
  return P;
}

// ---------- shells (clothes, hair): cut functions return > 0 where the shell does NOT exist
const SHIRT_T = 0.012, TROUSER_T = 0.009, HAIR_T = 0.011;
function shirtCut(p) { // hem of an untucked, worn T-shirt, a bit ragged; it rides over the hips
  const hem = 0.30 + 0.004 * (fbm(p, 14) - 0.5) - 0.025 * sstep(-0.15, -0.35, p[2]);
  return hem - p[1];
}
function trouserCut(p, sd) {         // rolled to mid-shin
  const S = SIDE[sd], dir = nrm(sub(S.foot, S.lowerLeg)), along = dot(sub(p, S.lowerLeg), dir);
  if (p[2] < S.lowerLeg[2] - 0.12) return -1;   // the seat and thighs are never below the shin hem
  return along - (0.33 + 0.003 * (fbm(p, 16) - 0.5));
}
function cuffBulge(p, sd) {
  const S = SIDE[sd], dir = nrm(sub(S.foot, S.lowerLeg)), along = dot(sub(p, S.lowerLeg), dir);
  return 0.007 * sstep(0.28, 0.31, along) * (1 - sstep(0.325, 0.332, along));
}
function sleeveCut(p, sd) {          // short sleeve, frayed edge
  const S = SIDE[sd], dir = nrm(sub(S.lowerArm, S.upperArm)), along = dot(sub(p, S.upperArm), dir);
  return along - (0.135 + 0.004 * (fbm(p, 16) - 0.5));
}
// hairline in the head's frame (origin at the cranium centre): high at the forehead, above the ears, low at the nape
const HC = [0, 0.902, -0.072];
function hairCut(p) {
  const q = sub(p, HC);
  const line = -0.062 + 0.105 * sstep(-0.04, 0.07, q[2]) + 0.045 * Math.pow(Math.min(1, Math.abs(q[0]) / 0.08), 4) * sstep(-0.09, -0.03, q[2]) * (1 - sstep(0.02, 0.06, q[2]));
  return line - q[1] + 0.006 * (fbm(p, 70) - 0.5);
}

// ---------- the field of one part: distance + which surface wins (material)
// MAT ids: 0 skin, 1 shirt, 2 trousers, 3 hair
export const MAT = { skin: 0, shirt: 1, trousers: 2, hair: 3 };
function makePart(name, prims) {
  prims.forEach(prep);
  const sd = prims._side || null;
  const legSide = (p) => (p[0] >= 0 ? 'L' : 'R');
  // Clothes are offsets of the FULL skin field (so no skin shows where two blended parts meet), restricted to a region:
  // which primitive group is nearest (torso / leg / foot / neck / head / arm) plus hem lines in metres.
  function field(p, list = prims, wantMat = false) {
    let skin = 1e9, gT = 1e9, gL = 1e9, gF = 1e9, gN = 1e9, gH = 1e9, hair = 1e9;
    const p0 = p[0], p1 = p[1], p2 = p[2];
    for (let i = 0; i < list.length; i++) {
      const P = list[i], d = primDs(P, p0, p1, p2);
      skin = smin(skin, d, P.k);
      switch (P.tags) {
        case 'torso': if (d < gT) gT = d; break;
        case 'leg': if (d < gL) gL = d; break;
        case 'foot': if (d < gF) gF = d; break;
        case 'neck': if (d < gN) gN = d; break;
        case 'hair': if (d < hair) hair = d; if (d < gH) gH = d; break;
        case 'head': if (d < gH) gH = d; break;
        default: break;
      }
    }
    if (name === 'body') {
      for (const s of [1, -1]) {            // eye sockets (subtle)
        const ex = p0 - 0.031 * s, ey = p1 - 0.886, ez = p2 - 0.05, de = Math.sqrt(ex * ex + ey * ey + ez * ez) - 0.0125;
        if (de < 0.03) skin = smax(skin, -de, 0.012);
      }
      let d = skin, m = 0;
      if (skin > 0.05) return wantMat ? [d, m] : d;
      const other = Math.min(gL, gF, gN, gH);
      // trousers: torso region below the waist, legs above the rolled hem
      const ls = p0 >= 0 ? 'L' : 'R';
      const trTorso = Math.max(gT - other, p1 - 0.345);
      const trLeg = Math.max(gL - Math.min(gT, gF, gN, gH), trouserCut(p, ls));
      const cutTr = Math.min(trTorso, trLeg);
      if (cutTr < 0.03) {
        const trFold = 0.0035 * Math.max(0, Math.sin((p1 - p2 * 0.6) * 85 + 4 * fbm(p, 7))) * (gL < gT ? 1 : 0.4);   // creases across the bent knee / lap
        const dtr = smax(skin - TROUSER_T - cuffBulge(p, ls) - 0.003 * (fbm(p, 24) - 0.5) - trFold, cutTr, 0.008);
        if (dtr < d) { d = dtr; m = 2; }
      }
      // shirt: torso region above the hem (the neck and the legs stay out)
      const cutSh = Math.max(gT - other, shirtCut(p));
      if (cutSh < 0.03) {
        // folds: loose drape, compression folds bunching at the lower back, diagonal tension folds from the shoulder
        // blades toward the armpits (the arms reach forward round the knees)
        const ax = Math.abs(p0);
        const back = sstep(-0.2, -0.3, p2);
        const folds = 0.004 * (fbm(p, 16) - 0.5)
          + 0.006 * Math.max(0, Math.sin(p1 * 80 + 3 * fbm(p, 9))) * sstep(0.31, 0.38, p1) * sstep(0.48, 0.40, p1)
          + 0.006 * Math.pow(Math.max(0, Math.sin((p0 + 0.35 * (p1 - 0.6) * Math.sign(p0)) * 48 + 2.5 * fbm(p, 6))), 2) * sstep(0.36, 0.46, p1) * sstep(0.64, 0.54, p1) * back
          + 0.004 * Math.max(0, Math.sin((p1 + ax * 0.9) * 70 + 2 * fbm(p, 8))) * sstep(0.50, 0.57, p1) * sstep(0.68, 0.61, p1) * sstep(0.05, 0.11, ax);
        const dsh = smax(skin - SHIRT_T - folds, cutSh, 0.008);
        if (dsh < d) { d = dsh; m = 1; }
      }
      // hair: shell of the cranium above the hairline
      if (hair < 0.05) {
        const dh = smax(hair - HAIR_T - 0.0045 * (fbm(p, 55) - 0.5) - 0.002 * vnoise(p0 * 260, p1 * 90, p2 * 260), hairCut(p), 0.006);
        if (dh < d) { d = dh; m = 3; }
      }
      return wantMat ? [d, m] : d;
    }
    // arms: short sleeve over the upper arm (offset of the whole arm field, cut at the frayed hem)
    let d = skin, m = 0;
    const S = SIDE[sd], ux = S.lowerArm[0] - S.upperArm[0], uy = S.lowerArm[1] - S.upperArm[1], uz = S.lowerArm[2] - S.upperArm[2], ul = Math.hypot(ux, uy, uz);
    const along = ((p0 - S.upperArm[0]) * ux + (p1 - S.upperArm[1]) * uy + (p2 - S.upperArm[2]) * uz) / ul;
    if (along < 0.17 && skin < 0.05) {
      const ds = smax(skin - SHIRT_T - 0.002 - 0.006 * sstep(0.04, 0.135, along) - 0.0025 * (fbm(p, 12) - 0.5), sleeveCut(p, sd), 0.006);
      if (ds < d) { d = ds; m = 1; }
    }
    return wantMat ? [d, m] : d;
  }
  return { name, prims, field, side: sd };
}

// ---------- surface nets with narrow-band block evaluation
function polygonize(part, h) {
  const prims = part.prims, bounds = prims.map(primBound);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const b of bounds) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b.c[a] - b.r); hi[a] = Math.max(hi[a], b.c[a] + b.r); }
  lo = lo.map((v) => v - 0.03); hi = hi.map((v) => v + 0.03);
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const BS = 8, bx = Math.ceil((nx - 1) / BS), by = Math.ceil((ny - 1) / BS), bz = Math.ceil((nz - 1) / BS);
  const V = new Float32Array(nx * ny * nz).fill(NaN);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const blockList = new Array(bx * by * bz).fill(null);
  const margin = 0.03 + 0.02;   // shells + blend radius
  let evals = 0;
  for (let kb = 0; kb < bz; kb++) for (let jb = 0; jb < by; jb++) for (let ib = 0; ib < bx; ib++) {
    const c = [lo[0] + (ib + 0.5) * BS * h, lo[1] + (jb + 0.5) * BS * h, lo[2] + (kb + 0.5) * BS * h];
    const hd = Math.sqrt(3) * BS * h / 2;
    const list = prims.filter((P, i) => len(sub(bounds[i].c, c)) < bounds[i].r + hd + margin);
    const dc = list.length ? part.field(c, list) : 1;
    evals++;
    if (!list.length || Math.abs(dc) > hd + 0.004) continue;   // whole block on one side of the surface
    blockList[ib + bx * (jb + by * kb)] = list;
    for (let k = kb * BS; k <= Math.min(nz - 1, (kb + 1) * BS); k++) for (let j = jb * BS; j <= Math.min(ny - 1, (jb + 1) * BS); j++) for (let i = ib * BS; i <= Math.min(nx - 1, (ib + 1) * BS); i++) {
      const q = idx(i, j, k);
      V[q] = part.field([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h], list); evals++;
    }
  }
  // one vertex per cell with a sign change
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [], vb = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  for (let kb = 0; kb < bz; kb++) for (let jb = 0; jb < by; jb++) for (let ib = 0; ib < bx; ib++) {
    const list = blockList[ib + bx * (jb + by * kb)]; if (!list) continue;
    for (let k = kb * BS; k < Math.min(nz - 1, (kb + 1) * BS); k++) for (let j = jb * BS; j < Math.min(ny - 1, (jb + 1) * BS); j++) for (let i = ib * BS; i < Math.min(nx - 1, (ib + 1) * BS); i++) {
      let neg = 0;
      for (let c = 0; c < 8; c++) { const v = V[idx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; cv[c] = v; if (v < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of EDGES) {
        if ((cv[a] < 0) === (cv[b] < 0)) continue;
        const t = cv[a] / (cv[a] - cv[b]);
        const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx_ = b & 1, by_ = (b >> 1) & 1, bz_ = (b >> 2) & 1;
        sx += ax + (bx_ - ax) * t; sy += ay + (by_ - ay) * t; sz += az + (bz_ - az) * t; n++;
      }
      cellV[cidx(i, j, k)] = pos.length;
      pos.push([lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h]);
      vb.push(list);
    }
  }
  // quads across every grid edge with a sign change (only inside evaluated blocks; elsewhere there is no surface)
  const tris = [];
  for (let kb = 0; kb < bz; kb++) for (let jb = 0; jb < by; jb++) for (let ib = 0; ib < bx; ib++) {
    if (!blockList[ib + bx * (jb + by * kb)]) continue;
    for (let k = Math.max(1, kb * BS); k < Math.min(nz - 1, (kb + 1) * BS); k++) for (let j = Math.max(1, jb * BS); j < Math.min(ny - 1, (jb + 1) * BS); j++) for (let i = Math.max(1, ib * BS); i < Math.min(nx - 1, (ib + 1) * BS); i++) {
      const v0 = V[idx(i, j, k)]; if (Number.isNaN(v0)) continue;
      const s0 = v0 < 0;
      let v1 = V[idx(i + 1, j, k)]; if (!Number.isNaN(v1) && (v1 < 0) !== s0) quad(cidx(i, j - 1, k - 1), cidx(i, j, k - 1), cidx(i, j, k), cidx(i, j - 1, k), s0);
      v1 = V[idx(i, j + 1, k)]; if (!Number.isNaN(v1) && (v1 < 0) !== s0) quad(cidx(i - 1, j, k - 1), cidx(i - 1, j, k), cidx(i, j, k), cidx(i, j, k - 1), s0);
      v1 = V[idx(i, j, k + 1)]; if (!Number.isNaN(v1) && (v1 < 0) !== s0) quad(cidx(i - 1, j - 1, k), cidx(i, j - 1, k), cidx(i, j, k), cidx(i - 1, j, k), s0);
    }
  }
  function quad(a, b, c, d, flip) {
    const A = cellV[a], B = cellV[b], C = cellV[c], D = cellV[d];
    if (A < 0 || B < 0 || C < 0 || D < 0) return;
    if (flip) tris.push(A, B, C, A, C, D); else tris.push(A, C, B, A, D, C);
  }
  return { pos, vb, tris, evals, grid: [nx, ny, nz] };
}

// gradient by the tetrahedron technique (4 evaluations)
function grad(f, p, e = 0.0012) {
  const k = [[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]];
  let g = [0, 0, 0];
  for (const v of k) { const d = f([p[0] + v[0] * e, p[1] + v[1] * e, p[2] + v[2] * e]); g = add(g, mul(v, d)); }
  return g;
}

// ---------- extra solids for ambient occlusion only (the log seat and the sand)
function sdLog(p) { const dy = p[1] - (0.128 - 0.142), dz = p[2] + 0.19; return Math.hypot(dy, dz) - 0.142; }

// ---------- colours (linear albedo) and roughness per vertex, from region rules in metres
const SAND = [0.30, 0.25, 0.15];
function shade(part, m, p, n, ao) {
  const n1 = fbm(p, 14), n2 = fbm(p, 60), up = Math.max(0, n[1]);
  let c, r;
  if (m === 0) {           // tanned, sun-reddened skin; darker knuckles/soles get sand
    c = [0.30, 0.165, 0.105];
    const burn = part.name === 'body' ? sstep(0.70, 0.78, p[1]) * sstep(-0.10, -0.16, p[2]) + sstep(0.07, 0.085, Math.abs(p[0])) * sstep(0.84, 0.86, p[1]) : 0.35;
    c = lerp3(c, [0.36, 0.15, 0.09], clamp(burn, 0, 1) * 0.5);
    c = mul(c, 0.9 + 0.2 * n1);
    if (part.name === 'body' && p[1] < 0.07) c = lerp3(c, SAND, 0.55 * sstep(0.07, 0.0, p[1]));   // sandy feet
    if (part.name === 'body' && p[1] > 0.78 && p[1] < 0.86 && p[2] > -0.03) c = lerp3(c, [0.05, 0.03, 0.02], 0.45 * sstep(0.86, 0.82, p[1]) * (0.7 + 0.3 * n2)); // stubble beard
    r = 0.5 + 0.1 * n2;
  } else if (m === 1) {    // ochre cotton, sun-faded on top, sweat on the back, sand at the hem
    c = [0.30, 0.215, 0.10];
    c = mul(c, 0.80 + 0.36 * n1);
    c = lerp3(c, [0.17, 0.13, 0.08], 0.25 * sstep(0.55, 0.75, fbm(p, 6)));   // grime and old stains
    c = lerp3(c, [0.40, 0.33, 0.20], 0.35 * up * sstep(0.45, 0.65, p[1]));
    if (part.name === 'body') c = mul(c, 1 - 0.18 * sstep(0.05, 0.0, Math.abs(p[0])) * sstep(0.4, 0.5, p[1]) * sstep(-0.3, -0.36, p[2])); // sweat stripe along the spine
    c = lerp3(c, SAND, 0.35 * sstep(0.36, 0.30, p[1]) * (part.name === 'body' ? 1 : 0));
    r = 0.86 + 0.08 * n2;
  } else if (m === 2) {    // faded navy canvas, worn knees and seat, sandy cuffs
    c = [0.072, 0.082, 0.098];
    c = mul(c, 0.85 + 0.3 * n1);
    c = lerp3(c, [0.12, 0.12, 0.12], 0.4 * up * sstep(0.42, 0.52, p[1]));
    c = lerp3(c, SAND, (0.55 * sstep(0.27, 0.15, p[1]) * (0.6 + 0.4 * n2) + 0.3 * sstep(0.24, 0.18, p[1])) * (p[2] > -0.05 ? 1 : 0.25)); // sandy cuffs; only a little dust on the seat
    r = 0.9;
  } else {                 // dark brown hair, strands
    c = mul([0.032, 0.018, 0.010], 0.7 + 0.6 * vnoise(p[0] * 300, p[1] * 120, p[2] * 300));
    c = lerp3(c, [0.09, 0.06, 0.035], 0.25 * up);
    r = 0.55;
  }
  const a = 0.25 + 0.75 * ao;
  return { c: mul(c, a), r };
}

// ---------- build everything
export function buildPersonData(opt = {}) {
  const tStart = (typeof performance !== 'undefined' ? performance : Date).now();
  const hBody = opt.hBody || 0.008, hArm = opt.hArm || 0.0058;
  const bones = skeleton(), boneIndex = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const parts = [makePart('body', bodyPrims()), makePart('armL', armPrims('L')), makePart('armR', armPrims('R'))];
  // whole-person field for AO (all parts + the log + the sand)
  // occlusion only needs the rough shape: hard min of all skin primitives (+1 cm for clothes), bounding-sphere early out
  const aoPrims = parts.flatMap((pt) => pt.prims).map((P) => ({ P, b: primBound(P) }));
  let aoList = aoPrims;
  const aoNear = (p) => { aoList = aoPrims.filter(({ b }) => Math.hypot(p[0] - b.c[0], p[1] - b.c[1], p[2] - b.c[2]) - b.r < 0.13); };
  const allField = (p) => {
    let d = Math.min(sdLog(p), p[1] + 0.01);
    for (let i = 0; i < aoList.length; i++) d = Math.min(d, primDs(aoList[i].P, p[0], p[1], p[2]) - 0.01);
    return d;
  };
  const out = { bones, meshes: [], stats: {} };
  for (const part of parts) {
    const h = part.name === 'body' ? hBody : hArm;
    const P = polygonize(part, h);
    const nV = P.pos.length;
    const position = new Float32Array(nV * 3), normal = new Float32Array(nV * 3), color = new Float32Array(nV * 3);
    const rough = new Float32Array(nV), matA = new Float32Array(nV), flutter = new Float32Array(nV);
    const skinIndex = new Uint16Array(nV * 4), skinWeight = new Float32Array(nV * 4);
    for (let v = 0; v < nV; v++) {
      const list = P.vb[v], f = (q) => part.field(q, list);
      let p = P.pos[v];
      for (let it = 0; it < 2; it++) {           // project onto the surface (Newton steps along the gradient)
        const d = f(p), g = grad(f, p), gl2 = dot(g, g);
        if (gl2 < 1e-12) break;
        let s = mul(g, -d / gl2); const sl = len(s); if (sl > h) s = mul(s, h / sl);
        p = add(p, s);
      }
      const n = nrm(grad(f, p));
      const [, m] = part.field(p, list, true);
      // AO from the whole person (arms shade the knees, the head shades the shoulders...)
      let occ = 0; aoNear(p);
      for (let i = 1; i <= 5; i++) { const hh = 0.012 * i * i * 0.6 + 0.004; occ += (hh - allField(add(p, mul(n, hh)))) * Math.pow(0.6, i) / hh; }
      const ao = clamp(1 - 0.9 * occ, 0, 1);
      const sc = shade(part, m, p, n, ao);
      position.set(p, v * 3); normal.set(n, v * 3); color.set(sc.c, v * 3);
      rough[v] = sc.r; matA[v] = m;
      // skin weights: distance to each bone's primitives (skin only), exp falloff over ~1.4 cm, top 4
      const bd = new Map();
      for (const q of part.prims) { const d = primD(q, p), o = bd.get(q.bone); if (o === undefined || d < o) bd.set(q.bone, d); }
      const db = [...bd.entries()];
      let dmin = Math.min(...db.map((x) => x[1]));
      const sig = m === 3 ? 0.004 : 0.014;
      let ws = db.map(([bn, d]) => [boneIndex[bn], Math.exp(-(d - dmin) / sig)]).sort((a, b) => b[1] - a[1]).slice(0, 4);
      if (m === 3) ws = [[boneIndex.head, 1]];                     // hair follows the head only
      const sum = ws.reduce((a, b) => a + b[1], 0);
      for (let i = 0; i < 4; i++) { const w = ws[i]; skinIndex[v * 4 + i] = w ? w[0] : 0; skinWeight[v * 4 + i] = w ? w[1] / sum : 0; }
      // which vertices flutter in the wind: loose shirt back/sleeves, hair tips
      flutter[v] = m === 1 ? (part.name === 'body' ? 0.5 + 0.5 * sstep(0.45, 0.33, p[1]) : 1) * (0.5 + 0.5 * sstep(-0.2, -0.33, p[2] + (part.name === 'body' ? 0 : -0.4))) : m === 3 ? 0.35 : 0;
    }
    const index = nV > 65535 ? new Uint32Array(P.tris) : new Uint16Array(P.tris);
    out.meshes.push({ name: part.name, position, normal, color, rough, mat: matA, flutter, skinIndex, skinWeight, index });
    out.stats[part.name] = { verts: nV, tris: P.tris.length / 3, evals: P.evals, grid: P.grid };
  }
  out.stats.ms = Math.round((typeof performance !== 'undefined' ? performance : Date).now() - tStart);
  return out;
}
