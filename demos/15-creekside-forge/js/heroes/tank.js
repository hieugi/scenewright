// Vintage motorbike fuel tank (52 × 30 × 25 cm, ~19 L), stood on its rear end in the back-right corner, leaning against
// the right wall. Owner: B4. The one modern-ish object (layout: modern).
// Shape (round 4, scenewright-procedural loft): lofted from cross-sections along its length — teardrop in plan (wide and
// tall at the front, narrow and low at the rear), domed ends, a frame tunnel (inverted U) under the belly, two shallow knee
// recesses on the rear flanks, a seam bead along the lower corners, filler cap on top towards the front, mounting tabs in
// the tunnel. Sections are resampled by arc length + turning so bends get vertices; normals are area-weighted over a closed
// mesh (no seam, poles at the ends), so the coat reflection has no polygon edges.
// Paint (scenewright-materials recipes/metallic-flake-paint.md + glints): aluminium flakes tinted by the pigment, in 3D
// object-space cells. Real flakes are far below a pixel, but a pixel holding one aligned flake still lights up (a glint
// is many times brighter than the paint around it), so instead of fading the flakes to their mean the cell size follows
// the pixel footprint (never under ~2.4 px, two levels blended): sparkle stays put on the surface at a given distance,
// switches on and off with the angle near the highlight, and fades to the smooth mean only beyond ~2 m. Only `normal`
// gets the flakes; the clear coat has its own smooth `clearcoatNormal` with a faint orange peel. Chips (weathering.md §3):
// borders in metres from the distance to the chip edge (field / |gradient|): lifted rim, grey primer band, bare steel with
// a little rust; only at edges, the seam and round the cap. Steel ⇒ tags ferrous (the rust mask is allowed there).
import { patchMaterial, floorRayFix, settleOn, lightLoop } from './common.js';

export const TANK = { L: 0.52, W: 0.15, H: 0.25 };
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const se = (c, n) => Math.sign(c) * Math.pow(Math.abs(c), 2 / n);

export function station(t) {
  const W = TANK.W * (0.42 + 0.58 * sm(0.0, 0.8, t));
  const top = 0.152 + 0.098 * Math.pow(Math.sin((Math.PI / 2) * Math.min(1, t / 0.72)), 1.3) - 0.02 * Math.pow(Math.max(0, t - 0.72) / 0.28, 2);
  const bot = 0.052 * (1 - sm(0.04, 0.62, t));
  const ef = t > 0.83 ? Math.pow(Math.max(0, 1 - Math.pow((t - 0.83) / 0.17, 2.6)), 1 / 2.6) : 1;
  const er = t < 0.1 ? Math.pow(Math.max(0, 1 - Math.pow((0.1 - t) / 0.1, 2.2)), 1 / 2.2) : 1;
  const tun = sm(0.02, 0.17, t) * (1 - sm(0.85, 0.97, t));
  return { t, W, top, bot, e: ef * er, Th: (0.048 + 0.03 * sm(0.2, 0.8, t)) * tun, Tw: 0.038 + 0.01 * t, yc: (top + bot) / 2 };
}
// knee recess: an oval 17 × 10 cm on the rear flank, centred just above the beltline (elliptic radius, 1 = its rim)
const kneeR = (t, y, yS) => Math.hypot((t - 0.27) / 0.165, (y - (yS + 0.008)) / 0.05);
// right half of a section, top centre -> right side -> bottom centre, dense; returns [[z, y], ...] and the seam index
function halfDense(st, M) {
  const { W, top, bot, Th, Tw, t } = st;
  const yS = bot + 0.47 * (top - bot), out = [];
  for (let i = 0; i <= M; i++) {
    const f = Math.PI / 2 - (i / M) * Math.PI, c = Math.max(0, Math.cos(f)), s = Math.sin(f);
    let z, y;
    if (s >= 0) { z = W * se(c, 2.5); y = yS + (top - yS) * se(s, 2.5); }
    else {
      z = W * se(c, 3.4); y = yS - (yS - bot) * se(-s, 3.4);
      y += Th * sm(1.5, 0.5, z / Tw) * sm(0.0, 0.3, -s);                               // frame tunnel (inverted U)
    }
    const kr = kneeR(t, y, yS);
    z -= 0.011 * sm(1.0, 0.4, kr) * sm(0.2, 0.6, c);                                   // knee recess
    out.push([z, y]);
  }
  return { pts: out, seamI: Math.round(M * 0.75) };                                  // seam at the lower corner (φ = −45°)
}
// resample by arc length + KB metres per radian of turning, so bends (tunnel lips, lower corners) get more vertices
const KB = 0.014;
function resample(pts, n) {
  const S = [0], U = [0];
  for (let i = 1; i < pts.length; i++) {
    const ds = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let dq = 0;
    if (i > 1) {
      const a = Math.atan2(pts[i - 1][1] - pts[i - 2][1], pts[i - 1][0] - pts[i - 2][0]), b = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
      dq = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    }
    S.push(S[i - 1] + ds); U.push(U[i - 1] + ds + KB * dq);
  }
  const tot = U[U.length - 1], out = [], sOut = [];
  let k = 0;
  for (let j = 0; j <= n; j++) {
    const u = (j / n) * tot;
    while (k < pts.length - 2 && U[k + 1] < u) k++;
    const f = Math.min(1, Math.max(0, (u - U[k]) / Math.max(1e-12, U[k + 1] - U[k])));
    out.push([pts[k][0] + f * (pts[k + 1][0] - pts[k][0]), pts[k][1] + f * (pts[k + 1][1] - pts[k][1])]); sOut.push(S[k] + f * (S[k + 1] - S[k]));
  }
  return { out, S: sOut, Sall: S };
}
/** Loft: nt rings (cosine-spaced, denser at the domed ends), 2*nh vertices per ring, a pole at each end. */
export function tankLoft({ nt = 120, nh = 80, M = 900 } = {}) {
  const Q = 2 * nh, L = TANK.L;
  const pos = [], seam = [], ends = [], knee = [], kr = [], idx = [], ringT = [];
  // pole at the rear
  const st0 = station(0); pos.push(-L / 2, st0.yc, 0); seam.push(0.1); ends.push(1); knee.push(0); kr.push(9);
  for (let i = 1; i < nt; i++) {
    const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / nt), st = station(t);
    const { pts, seamI } = halfDense(st, M);
    const sc = pts.map(([z, y]) => [z * st.e, st.yc + (y - st.yc) * st.e]);
    const { out, S, Sall } = resample(sc, nh);
    const sSeam = Sall[seamI];
    const ring = [];
    for (let j = 0; j <= nh; j++) ring.push([out[j][0], out[j][1], Math.abs(S[j] - sSeam)]);
    for (let j = nh - 1; j >= 1; j--) ring.push([-out[j][0], out[j][1], Math.abs(S[j] - sSeam)]);
    const yS = st.bot + 0.47 * (st.top - st.bot);
    for (const [z, y, d] of ring) { pos.push((t - 0.5) * L, y, z); seam.push(d); ends.push(1 - st.e); const r = kneeR(t, y, yS); kr.push(r); knee.push(sm(1.5, 0.9, r)); }
    ringT.push(t);
  }
  const st1 = station(1); pos.push(L / 2, st1.yc, 0); seam.push(0.1); ends.push(1); knee.push(0); kr.push(9);
  const R = nt - 1, V = (r, j) => 1 + r * Q + ((j + Q) % Q), last = 1 + R * Q;
  for (let j = 0; j < Q; j++) idx.push(0, V(0, j + 1), V(0, j));
  for (let r = 0; r < R - 1; r++) for (let j = 0; j < Q; j++) {
    const a = V(r, j), b = V(r, j + 1), c = V(r + 1, j), d = V(r + 1, j + 1);
    idx.push(a, b, c, b, d, c);
  }
  for (let j = 0; j < Q; j++) idx.push(last, V(R - 1, j), V(R - 1, j + 1));
  const nrm = normals(pos, idx);
  // orientation: the top-centre normal of the middle ring must point up (+y)
  const mid = V(Math.floor(R / 2), 0);
  if (nrm[mid * 3 + 1] < 0) { for (let k = 0; k < idx.length; k += 3) { const tmp = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = tmp; } for (let k = 0; k < nrm.length; k++) nrm[k] = -nrm[k]; }
  // edge attribute: curvature (1/m) to the ring and cross-ring neighbours, plus the domed ends
  const edge = new Float32Array(pos.length / 3);
  const curv = (a, b) => {
    const d = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    const c = nrm[a * 3] * nrm[b * 3] + nrm[a * 3 + 1] * nrm[b * 3 + 1] + nrm[a * 3 + 2] * nrm[b * 3 + 2];
    return Math.acos(Math.min(1, Math.max(-1, c))) / Math.max(d, 1e-5);
  };
  edge[0] = edge[last] = 1;
  for (let r = 0; r < R; r++) for (let j = 0; j < Q; j++) {
    const v = V(r, j);
    let k = Math.max(curv(v, V(r, j + 1)), curv(v, V(r, j - 1)));
    if (r > 0) k = Math.max(k, curv(v, V(r - 1, j)));
    if (r < R - 1) k = Math.max(k, curv(v, V(r + 1, j)));
    edge[v] = Math.min(1.2, sm(14, 45, k) * (1 - knee[v]) + 1.2 * ends[v]);   // ends: the last ~3 cm of each dome
  }
  return { pos: new Float32Array(pos), idx, nrm, edge, seam: new Float32Array(seam), kr, Q, R, ringT, V };
}
export function normals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += nx; n[o + 1] += ny; n[o + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

function tankGeometry(THREE) {
  const m = tankLoft();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
  g.setAttribute('aEdge', new THREE.BufferAttribute(m.edge, 1));
  g.setAttribute('aSeam', new THREE.BufferAttribute(m.seam, 1));
  g.setIndex(m.idx);
  g.userData.loft = m;
  return g;
}

const TANK_GLSL = /* glsl */ `
uniform vec3 uPaint, uFlake, uPrimer, uSteel, uRust, uDust;
uniform float uChip, uDustAmt, uCapY, uGlint;
uniform vec3 uCap;                                        // filler cap: xy = its (x, z) in object space, z = its radius
varying float vEdge;
varying float vSeam;
// One flake level: cells of size cs (m), one flake per cell (a disc of radius r cells round a jittered point, r < 0.5,
// so the 2×2×2 cells nearest the point are enough). Returns the flake's coverage of this pixel, its tilted normal in nOut.
float flakeLevel(vec3 p, float cs, float fp, float seed, float rad, float spread, vec3 N, vec3 T, vec3 B, out vec3 nOut) {
  vec3 q = p / cs, c = floor(q), f = fract(q), s0 = step(0.5, f) - 1.0;
  float best = 0.0; vec3 bh = vec3(0.5);
  for (int z = 0; z < 2; z++) for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec3 o = s0 + vec3(x, y, z), h = b4hash3s(c + o, seed);
    float r = rad * (0.75 + 0.5 * fract(h.x * 13.7 + h.y * 3.1));
    float d = length(o + h - f);
    float m = 1.0 - smoothstep(r - fp / cs, r + fp / cs, d);
    if (m > best) { best = m; bh = b4hash3s(c + o + vec3(41.0, 7.0, 19.0), seed); }
  }
  vec2 t = (bh.xy * 2.0 - 1.0) * spread;
  nOut = normalize(N + T * t.x + B * t.y);
  return best;
}
// flakes for one population (base size c0): the level follows the pixel footprint, two levels cross-faded
float flakeGlint(vec3 p, float c0, float fp, float seed, float rad, float spread, vec3 N, vec3 T, vec3 B, out vec3 nOut, out float lv) {
  lv = log2(max(c0, 2.0 * fp) / c0);
  float l0 = floor(lv), a = lv - l0, cs = c0 * exp2(l0);
  vec3 n0, n1;
  float m0 = flakeLevel(p, cs, fp, seed + l0, rad, spread, N, T, B, n0);
  float m1 = flakeLevel(p, 2.0 * cs, fp, seed + l0 + 1.0, rad, spread, N, T, B, n1);
  float m = mix(m0, m1, a);
  nOut = normalize(N * 1e-3 + n0 * m0 * (1.0 - a) + n1 * m1 * a);
  return m;
}
float chipField(vec3 p) { return 0.75 * b4fbm(p * 70.0) + 0.25 * b4fbm(p * 240.0 + 7.0); }   // ~0.1..0.9, mean 0.5
`;

const FLAKE_LIGHT = /* glsl */ `
vec3 gB4FlakeN; float gB4FlakeCov; vec3 gB4Unsh;
vec3 flakeLight(vec3 P, vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 base) {
  float nl = max(dot(N, L), 0.0);
  gB4Unsh += radiance * nl;
  if (gB4FlakeCov <= 0.0 || nl <= 0.0) return vec3(0.0);
  vec3 hh = normalize(L + V);
  float c = max(dot(gB4FlakeN, hh), 0.0), a2 = 0.01;
  float dd = c * c * (a2 - 1.0) + 1.0;
  return radiance * nl * (a2 / (3.14159265 * dd * dd)) / (4.0 * max(dot(N, V), 0.2)) * gB4FlakeCov;
}
` + lightLoop('flakeLight');

function paintMaterial(THREE, ctx, tier, cap) {
  const PV = ctx.lib.physicalValues.MATERIALS;
  const st = PV.ironRaw.albedo, ru = PV.rust.albedo;
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.065 });
  const twoLayers = tier !== 'low';
  const paint = new THREE.Color(0.26, 0.02, 0.028);            // deep oxblood metallic (estimate)
  const hue = paint.clone().multiplyScalar(1 / 0.26);
  patchMaterial(m, `flake-paint-r4b-${twoLayers ? 2 : 1}`, {
    uniforms: {
      uPaint: { value: paint },
      // aluminium flake seen through the red binder: half silver, half the paint hue at full value
      uFlake: { value: new THREE.Color(0.86, 0.86, 0.86).lerp(hue.clone().multiplyScalar(0.86), 0.6) },   // ≈ (0.86, 0.38, 0.40)
      uPrimer: { value: new THREE.Color(0.3, 0.3, 0.29) },         // grey primer, dielectric (estimate)
      uSteel: { value: new THREE.Color(st[0] * 0.7, st[1] * 0.68, st[2] * 0.66) },   // worn, slightly oxidised
      uRust: { value: new THREE.Color(ru[0], ru[1], ru[2]) },
      uDust: { value: new THREE.Color(0.26, 0.24, 0.21) },
      uChip: { value: 0.86 }, uDustAmt: { value: 0.16 }, uGlint: { value: 0.6 },
      uCap: { value: new THREE.Vector3(cap.x, cap.z, cap.r) }, uCapY: { value: cap.y - 0.03 },
    },
    vertexPars: 'attribute float aEdge; attribute float aSeam; varying float vEdge; varying float vSeam;',
    vertexMain: 'vEdge = aEdge; vSeam = aSeam;',
    floorRay: floorRayFix(THREE, ctx.layout.shed),
    fragPars: TANK_GLSL,
    lightPars: FLAKE_LIGHT,
    afterNormal: /* glsl */ `
    float b4Coat = 1.0, b4CoatRough = 0.065, b4SpecW = 0.0, b4Peel = 0.0;
    vec3 b4SpecTint = vec3(0.0);
    {
      vec3 P = -vViewPosition, Vv = normalize(vViewPosition);
      vec3 Ng = normal;
      float fp = max(0.7 * length(fwidth(vObjPos)), 1e-6);   // pixel footprint in metres
      // chips only where something knocks the paint: tight bends and the domed ends (edge attribute from the mesh
      // curvature), the seam bead along the lower corners, a ring round the filler cap. Field minus threshold, distance in
      // metres = value / |gradient| (finite differences, 1 mm): lifted paint rim, grey primer band 0.6-1.6 mm, bare steel.
      float edgeW = smoothstep(0.6, 1.0, vEdge);
      float seamW = 1.0 - smoothstep(0.002, 0.01, vSeam);
      float rc = length(vObjPos.xz - uCap.xy);
      float capW = (1.0 - smoothstep(uCap.z + 0.003, uCap.z + 0.012, rc)) * step(uCapY, vObjPos.y);
      float thr = uChip - 0.3 * edgeW - 0.3 * capW - 0.26 * seamW;
      float f0 = chipField(vObjPos);
      float e = 0.001;
      vec3 gr = vec3(chipField(vObjPos + vec3(e, 0, 0)) - f0, chipField(vObjPos + vec3(0, e, 0)) - f0, chipField(vObjPos + vec3(0, 0, e)) - f0) / e;
      float dChip = (f0 - thr) / max(length(gr), 1e-3);        // > 0 inside a chip (metres)
      // AA width = the pixel footprint (round 3: fwidth(dChip) spiked and sprinkled primer specks, the "salt")
      float aa = fp;
      if (f0 < thr - 0.12) dChip = min(dChip, -4.0 * aa);
      float inChip = smoothstep(-aa, aa, dChip);
      float band = 0.0006 + 0.001 * b4vnoise(vObjPos * 160.0);
      float bare = smoothstep(band - aa, band + aa, dChip);
      float rim = (1.0 - inChip) * (1.0 - smoothstep(0.0, 0.0005 + aa, -dChip));
      float rustM = smoothstep(0.002, 0.006, dChip - band) * smoothstep(0.35, 0.65, b4fbm(vObjPos * 400.0));
      // seam: a rolled lap bead ~3.5 mm wide, 0.6 mm proud, under the paint
      float bead = 0.0006 * exp(-pow(vSeam / 0.0018, 2.0));
      float h = bead + 0.00003 * rim - 0.00012 * inChip - 0.00005 * bare + 0.00002 * rustM * b4vnoise(vObjPos * 5000.0);
      normal = b4bump(P, Ng, h);
      vec3 Nb = normal;
      // flakes: two populations (0.4 / 0.28 mm base cells), cell >= 2.4 px, faded to the smooth mean past level ~4.5
      vec3 T = normalize(cross(abs(Ng.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), Ng)), B = cross(Ng, T);
      vec3 nA, nB; float lvA, lvB;
      float mA = flakeGlint(vObjPos, 0.0004, fp, 3.0, 0.24, 0.2, Nb, T, B, nA, lvA);
      float mB = 0.0; nB = Nb; lvB = lvA;
      ${twoLayers ? 'mB = flakeGlint(vObjPos + 0.37, 0.00028, fp, 11.0, 0.2, 0.22, Nb, T, B, nB, lvB);' : ''}
      float wNear = 1.0 - smoothstep(2.5, 4.5, lvA);
      // dust on upward faces (world up in view space), in slow fbm patches
      vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      float dust = smoothstep(0.35, 0.9, dot(Ng, upV)) * uDustAmt * smoothstep(0.35, 0.8, b4fbm(vObjPos * 30.0));
      // the flakes do not change the shading normal (the base keeps their smooth mean, so the room's reflection stays
      // even): they add their own glint per punctual light after the lights (FLAKE_LIGHT), only where a flake faces the
      // half vector, i.e. near the highlight
      gB4FlakeCov = clamp(max(mA, mB), 0.0, 1.0) * wNear * (1.0 - inChip) * (1.0 - dust);
      gB4FlakeN = mA >= mB ? nA : nB;
      normal = Nb;
      // flop: lighter face-on, darker at grazing
      float ndv = clamp(dot(Ng, Vv), 0.0, 1.0);
      vec3 paint = uPaint * mix(0.7, 1.1, pow(ndv, 0.5));
      // the base paint between resolved flakes: the unresolved finer flakes give a broad red metallic lobe
      float baseRough = b4specAA(Nb, 0.4);
      vec3 metal = mix(uSteel, uRust, rustM);
      vec3 col = mix(paint, uPrimer, inChip);
      col = mix(col, metal, bare);
      col = mix(col, uDust, dust);
      diffuseColor.rgb = col;
      metalnessFactor = mix(mix(0.55, 0.0, inChip), 1.0 - rustM, bare) * (1.0 - dust);
      roughnessFactor = mix(mix(baseRough, 0.7, inChip), mix(0.5, 0.88, rustM), bare);
      roughnessFactor = mix(roughnessFactor, 0.9, dust);
      b4Coat = (1.0 - inChip) * (1.0 - 0.85 * dust);
      b4CoatRough = mix(0.065, 0.5, dust);   // an old coat, slightly hazed: the doorway's reflection keeps soft edges
      // dielectric part of the base: pigment-tinted reflectance, not a white F0 (no white specks off the flakes)
      b4SpecTint = mix(uPaint, vec3(0.4, 0.39, 0.39), 0.15);
      b4SpecW = (1.0 - inChip) * (1.0 - dust);
      // orange peel of the clear coat: ~3 µm over ~3 mm, faded when it would fall under 2 px
      b4Peel = 0.000003 * (b4vnoise(vObjPos * 340.0) + 0.5 * b4vnoise(vObjPos * 690.0 + 5.0)) * (1.0 - smoothstep(0.25, 0.5, fp * 340.0)) * (1.0 - inChip);
    }`,
    afterMaterial: /* glsl */ `
    material.specularColor = mix(material.specularColor, b4SpecTint, b4SpecW);
    material.specularF90 = mix(material.specularF90, 0.4, b4SpecW);   // the coat gives the white grazing reflection
    #ifdef USE_CLEARCOAT
      material.clearcoat *= b4Coat;
      material.clearcoatRoughness = max(material.clearcoatRoughness, b4CoatRough);
      clearcoatNormal = b4bump(-vViewPosition, clearcoatNormal, b4Peel);
    #endif`,
    afterLights: /* glsl */ `
    {
      // flake glints: per punctual light, GGX lobe (alpha 0.1) round each flake's own normal, times its coverage; shadowed
      // like the paint (ratio of the paint's shadowed direct diffuse to the unshadowed sum of the same lights)
      vec3 Pv = -vViewPosition, Vv = normalize(vViewPosition);
      gB4Unsh = vec3(0.0);
      vec3 gl = b4EachLight(Pv, normal, Vv, vec3(0.0));
      float un = dot(gB4Unsh * material.diffuseColor * RECIPROCAL_PI, vec3(1.0));
      float sh = un > 1e-7 ? clamp(dot(reflectedLight.directDiffuse, vec3(1.0)) / un, 0.0, 1.0) : 0.0;
      reflectedLight.directSpecular += gl * uFlake * uGlint * sh;
    }`,
  });
  m.userData.rustMask = true;
  ctx.materials.register('tankFlakePaint', m, ['paint', 'steel', 'ferrous', 'flake']);
  return m;
}

function contactShade(THREE, pts, kind, level, k, strength) {
  const near = pts.filter((p) => (kind === 'floor' ? p.y - level : level - p.x) < 4 * k);
  if (!near.length) return null;
  const U = (p) => (kind === 'floor' ? p.x : p.z), V = (p) => (kind === 'floor' ? p.z : p.y);
  const pad = 3 * k;
  const u0 = Math.min(...near.map(U)) - pad, u1 = Math.max(...near.map(U)) + pad;
  const v0 = Math.min(...near.map(V)) - pad, v1 = Math.max(...near.map(V)) + pad;
  const N = 48, data = new Uint8Array(N * N * 4), step = Math.max(1, Math.floor(near.length / 900));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    // texel row j runs along the plane's local +y: world −z on the floor (turned −90° about x), world +y on the wall
    const u = u0 + ((i + 0.5) / N) * (u1 - u0), fj = (j + 0.5) / N, w = kind === 'floor' ? v1 - fj * (v1 - v0) : v0 + fj * (v1 - v0);
    let d2 = Infinity;                                     // max of exp(-d/k) = exp(-min d / k): one exp per texel
    for (let n = 0; n < near.length; n += step) {
      const p = near[n];
      const a = kind === 'floor' ? p.x - u : level - p.x, b = kind === 'floor' ? p.y - level : p.z - u, c = kind === 'floor' ? p.z - w : p.y - w;
      const q = a * a + b * b + c * c; if (q < d2) d2 = q;
    }
    const occ = Math.exp(-Math.sqrt(d2) / k);
    const ex = Math.min(i + 0.5, N - i - 0.5, j + 0.5, N - j - 0.5) / (N * 0.12);   // fade at the decal border
    const a = strength * Math.pow(occ, 1.3) * Math.min(1, ex);
    data.set([0, Math.round(255 * a), 0, 255], (j * N + i) * 4);
  }
  const tex = new THREE.DataTexture(data, N, N); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, alphaMap: tex, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const geo = new THREE.PlaneGeometry(u1 - u0, v1 - v0);
  const m = new THREE.Mesh(geo, mat);
  if (kind === 'floor') { m.rotation.x = -Math.PI / 2; m.position.set((u0 + u1) / 2, level, (v0 + v1) / 2); }
  else { m.rotation.y = -Math.PI / 2; m.position.set(level, (v0 + v1) / 2, (u0 + u1) / 2); }
  m.name = `tankContact_${kind}`; m.castShadow = false; m.receiveShadow = false; m.userData.contactShade = true;
  return m;
}

export function buildTank(ctx, h) {
  const { THREE } = ctx;
  const PV = ctx.lib.physicalValues.MATERIALS;
  const local = new THREE.Group();
  const geo = tankGeometry(THREE), lo = geo.userData.loft;
  const P = (v) => new THREE.Vector3(lo.pos[v * 3], lo.pos[v * 3 + 1], lo.pos[v * 3 + 2]);
  const N = (v) => new THREE.Vector3(lo.nrm[v * 3], lo.nrm[v * 3 + 1], lo.nrm[v * 3 + 2]);
  const ringAt = (t) => lo.ringT.reduce((b, q, i) => (Math.abs(q - t) < Math.abs(lo.ringT[b] - t) ? i : b), 0);
  // filler cap: top centre, front third, set on the surface normal there
  const rc = ringAt(0.68), vCap = lo.V(rc, 0), capP = P(vCap), capN = N(vCap);
  const cap = { x: capP.x, y: capP.y, z: 0, r: 0.046 };
  const paint = paintMaterial(THREE, ctx, ctx.quality.tier, cap);
  const body = new THREE.Mesh(geo, paint); body.castShadow = body.receiveShadow = true; local.add(body);
  const cr = PV.chrome.albedo;
  const chrome = ctx.materials.register('tankChrome', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(cr[0], cr[1], cr[2]), metalness: 1, roughness: 0.16 }), ['chrome', 'steel', 'ferrous']);
  const capG = new THREE.Group();
  capG.position.copy(capP); capG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), capN);
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.047, 0.012, 48), chrome); bezel.position.y = -0.002; capG.add(bezel);   // welded neck ring, half sunk
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.01, 48), chrome); lid.position.y = 0.008; capG.add(lid);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.036, 40, 8, 0, Math.PI * 2, 0, 0.42), chrome); dome.position.y = 0.0065; capG.add(dome);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.022, 12), chrome); hinge.rotation.x = Math.PI / 2; hinge.position.set(0.041, 0.008, 0); capG.add(hinge);
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.004, 0.012), chrome); latch.position.set(-0.042, 0.011, 0); capG.add(latch);
  local.add(capG);
  // mounting: a rubber-bushed cross tube under the tunnel roof at the front, a tongue with a grommet at the rear, both
  // inside the tunnel (never the lowest point or the wall contact); painted like the tank (plain, no flakes)
  const tabPaint = ctx.materials.register('tankTabPaint', new THREE.MeshPhysicalMaterial({ color: 0x3d0508, metalness: 0.3, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.08 }), ['paint', 'steel', 'ferrous']);
  const rb = PV.rubber.albedo;
  const rubber = ctx.materials.register('tankRubber', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(rb[0] * 2, rb[1] * 2, rb[2] * 2), roughness: 0.75 }), ['rubber']);
  const roofY = (t) => { const s = station(t); return s.yc + (s.bot + s.Th - s.yc) * s.e; };
  const tF = 0.8, xF = (tF - 0.5) * TANK.L, yF = roofY(tF), twF = station(tF).Tw;
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.3 * twF, 16), tabPaint); tube.rotation.x = Math.PI / 2; tube.position.set(xF, yF - 0.008, 0); local.add(tube);
  for (const s of [-1, 1]) { const bush = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 16), rubber); bush.rotation.x = Math.PI / 2; bush.position.set(xF, yF - 0.009, s * 0.4 * twF); local.add(bush); }
  const tR = 0.14, xR = (tR - 0.5) * TANK.L, yR = roofY(tR);
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.003), tabPaint); tongue.position.set(xR, yR - 0.011, 0); local.add(tongue);
  const grom = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0025, 8, 20), rubber); grom.position.set(xR + 0.004, yR - 0.013, 0); local.add(grom);
  // petcock (brass) screwed into the belly pan, left of the tunnel, rear half
  const rp = ringAt(0.4);
  let vp = lo.V(rp, 0), best = 1e9;
  for (let j = 0; j < lo.Q; j++) { const v = lo.V(rp, j), p = P(v); if (p.y < 0.06 && Math.abs(p.z - 0.078) < best) { best = Math.abs(p.z - 0.078); vp = v; } }
  const pp = P(vp), pn = N(vp);
  const ba = PV.brass.albedo;
  const brass = ctx.materials.register('tankPetcockBrass', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(ba[0] * 0.8, ba[1] * 0.75, ba[2] * 0.6), metalness: 1, roughness: 0.45 }), ['brass', 'metal', 'nonferrous']);
  const pcG = new THREE.Group(); pcG.position.copy(pp); pcG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pn);
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6), brass); nut.position.y = 0.003; pcG.add(nut);
  const pcb = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.024, 12), brass); pcb.position.y = 0.018; pcG.add(pcb);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.004, 0.018), brass); lever.position.set(0.007, 0.02, 0.006); pcG.add(lever);
  local.add(pcG);

  // Stood on its rear end in the back-right corner, leaning 23° against the RIGHT wall; the belly (frame tunnel) faces the
  // wall, the filler cap and the top face the room, rolled 20° so the flank faces the camera side. Statics: the rear dome
  // rests on the floor, the volume centroid lies wall-side of that contact, so it tips onto the wall and the nose (front
  // belly lips) touches it (checked: `contact.leanMargin` > 0).
  const lean = 0.4, roll = -0.35;
  const sl = Math.sin(lean), cl = Math.cos(lean);
  const X = new THREE.Vector3(sl, cl, 0);                                  // rear → nose: up, toward the right wall (+x)
  const Y = new THREE.Vector3(-cl, sl, 0).multiplyScalar(Math.cos(roll)).add(new THREE.Vector3(0, 0, Math.sin(roll)));
  const Z = new THREE.Vector3().crossVectors(X, Y);
  local.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  const g = new THREE.Group(); g.name = 'tank'; g.add(local);
  g.position.set(h.x, h.y, h.z);
  ctx.scene.add(g);
  settleOn(THREE, g, h.y);
  // slide until the nose touches the right wall's inner face; keep its back 2 cm in front of the corner post
  const S = ctx.layout.shed, wallX = S.inner.x1 - 0.002, postZ = S.inner.z0 + 0.1;
  let bb = new THREE.Box3().setFromObject(g, true);
  g.position.x += wallX - bb.max.x;
  g.position.z += Math.max(0, postZ + 0.02 - bb.min.z) - Math.max(0, bb.min.z - (postZ + 0.06));
  g.updateWorldMatrix(true, true);
  bb = new THREE.Box3().setFromObject(g, true);
  // contact from the actual vertices (not a box): the floor patch, the wall point, the volume centroid
  const pts = [], v = new THREE.Vector3(), pa = body.geometry.attributes.position, ix = body.geometry.index.array;
  for (let i = 0; i < pa.count; i++) pts.push(v.fromBufferAttribute(pa, i).applyMatrix4(body.matrixWorld).clone());
  let minY = Infinity, maxX = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); }
  let vol = 0; const com = new THREE.Vector3(), t = new THREE.Vector3();
  for (let k = 0; k < ix.length; k += 3) {
    const p0 = pts[ix[k]], p1 = pts[ix[k + 1]], p2 = pts[ix[k + 2]];
    const dv = p0.dot(t.crossVectors(p1, p2)) / 6; vol += dv;
    com.addScaledVector(p0, dv / 4).addScaledVector(p1, dv / 4).addScaledVector(p2, dv / 4);
  }
  com.multiplyScalar(1 / vol);
  const patch = pts.filter((p) => p.y < minY + 0.003);
  const patchMaxX = Math.max(...patch.map((p) => p.x));
  const ctr = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
  const contact = {
    floorGap: +(bb.min.y - h.y).toFixed(4), lowestVertexGap: +(minY - h.y).toFixed(4),
    wallGap: +(S.inner.x1 - maxX).toFixed(4), wall: 'right',
    floorPatch: { n: patch.length, len: +(Math.max(...patch.map((p) => p.z)) - Math.min(...patch.map((p) => p.z))).toFixed(3) },
    leanMargin: +(com.x - patchMaxX).toFixed(3),            // > 0: centroid wall-side of the floor contact, so it leans
    fromLayout: +Math.hypot(g.position.x - h.x, g.position.z - h.z).toFixed(3),
    volumeL: +(vol * 1000).toFixed(1),
    boxCentre: [+ctr.x.toFixed(3), +ctr.y.toFixed(3), +ctr.z.toFixed(3)], boxSize: [+sz.x.toFixed(3), +sz.y.toFixed(3), +sz.z.toFixed(3)],
  };
  // contact shading: soft occlusion on the floor under the rear dome and on the wall at the nose (shadow-map bias lifts
  // the cast shadow off a contact by 1-2 cm; real ambient occlusion darkens it). Black, alpha from the tank's own
  // vertices: alpha = max exp(-distance / 3 cm) over nearby vertices. Kept out of the claim (not part of the object's size).
  const decals = [contactShade(THREE, pts, 'floor', h.y + 0.0008, 0.035, 0.55), contactShade(THREE, pts, 'wall', S.inner.x1 - 0.0008, 0.03, 0.45)].filter(Boolean);
  for (const d of decals) ctx.scene.add(d);
  return { group: g, materials: [paint, chrome, brass, tabPaint, rubber], contact, extras: decals };
}
