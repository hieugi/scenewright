// Creekside Forge: terrain, creek bed, banks, packed-earth path (B1 World). SCENE-BRIEF.md §2, §4.
// One mesh from layout.terrain.height (the creek bed is already carved there: below waterY inside the creek, banks
// eased up), on a tensor grid that is fine (≈0.2 m) around the shed, mud bank, boulder and creek and coarse (1 m) in the
// backdrop: ≈40k triangles. Ground look from five baked code layers (js/world/ground-layers.js: leaf litter, moss,
// packed path, creek silt and pebbles, dried mud) in two texture arrays, blended per vertex weights with a height blend,
// plus a wet dark band near the water, rain wetness (env.rain: darker porous ground, lower roughness) and macro variation
// against tiling. Lit by the stock MeshStandardMaterial (lights, shadows, fog, tone mapping) through onBeforeCompile.
// Mud bank look: mudbank.js (MUD_GLSL). Exposes ctx.modules.terrain = { mesh, pathDistance(x, z), bakePromise, ... }.
import { createGroundArrays, bakeGround } from './world/ground-bake.js';
import { LAYERS, LAYER_NAMES } from './world/ground-layers.js';
import { MUD_GLSL } from './mudbank.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// fixed value noise (same family as layout.js) for the layer masks
function vh(ix, iz, s) { let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, z, s = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(vh(ix, iz, s), vh(ix + 1, iz, s), ux), lerp(vh(ix, iz + 1, s), vh(ix + 1, iz + 1, s), ux), uz);
}

/** Packed-earth paths (polylines, metres): shed front → along the near bank above the mud → around the boulder; shed → trough. */
export const PATHS = [
  { w: 0.9, pts: [[0.4, 1.9], [-0.9, 3.2], [-2.6, 3.9], [-4.6, 3.95], [-6.6, 3.2], [-8.4, 2.45], [-10.4, 2.6], [-13, 3.1]] },
  { w: 0.8, pts: [[1.4, 2.0], [2.7, 1.9], [3.7, 1.25]] },
];
function segDist(x, z, a, b) {
  const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1;
  const f = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
  return Math.hypot(x - a[0] - ex * f, z - a[1] - ez * f);
}
/** Distance to the nearest path centreline minus its half-width (≤ 0 on the path). */
export function pathDistance(x, z) {
  let d = Infinity;
  for (const p of PATHS) for (let i = 0; i + 1 < p.pts.length; i++) d = Math.min(d, segDist(x, z, p.pts[i], p.pts[i + 1]) - p.w / 2);
  return d;
}

/** 1D axis: step `fine` inside [c0, c1], growing to `coarse` 5 m outside. */
function axis(a0, a1, c0, c1, fine, coarse) {
  const out = [a0];
  let x = a0;
  while (x < a1 - 1e-6) {
    const out_ = Math.max(c0 - x, 0, x - c1);
    x = Math.min(a1, x + lerp(fine, coarse, smoothstep(0, 5, out_)));
    out.push(x);
  }
  return out;
}

const VERT_DECL = /* glsl */ `
attribute vec4 aMix;
attribute vec2 aWater;
attribute vec2 aWet;
varying vec4 vMix;
varying vec2 vWater;
varying vec2 vWet;
varying vec3 vGW;
varying vec3 vGN;
`;
const FRAG_DECL = /* glsl */ `
uniform highp sampler2DArray uGA;
uniform highp sampler2DArray uGB;
uniform vec4 uTileInv;     // 1 / tile (m) for layers 0..3
uniform float uTileInv4;   // mud
uniform float uRain;
varying vec2 vWet;         // round 5: (x) ground within ~4 m of the shed's open front + eave drip line, (y) local hollow
// round 4 contact (light critic: nothing touches the ground): footprints from ctx.layout. uCB[i] = (cx, cz, half x,
// half z) of an oriented box, uCR[i] = (cos rot, sin rot, falloff m, strength); uCE = boulder ground ellipse (cx, cz, rx,
// rz), uCEr = (cos yaw, sin yaw)
#define CONTACT_N 9
uniform vec4 uCB[CONTACT_N]; uniform vec4 uCR[CONTACT_N]; uniform vec4 uCE; uniform vec2 uCEr;
varying vec4 vMix;
varying vec2 vWater;
varying vec3 vGW;
varying vec3 vGN;
float gHash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
}
${MUD_GLSL}
vec3 gAlb; float gRough; float gAO; vec3 gNW;
void groundEval() {
  vec2 xz = vGW.xz;
  vec4 A[5]; vec4 B[5];
  A[0] = texture(uGA, vec3(xz * uTileInv.x, 0.0)); B[0] = texture(uGB, vec3(xz * uTileInv.x, 0.0));
  A[1] = texture(uGA, vec3(xz * uTileInv.y, 1.0)); B[1] = texture(uGB, vec3(xz * uTileInv.y, 1.0));
  A[2] = texture(uGA, vec3(xz * uTileInv.z, 2.0)); B[2] = texture(uGB, vec3(xz * uTileInv.z, 2.0));
  A[3] = texture(uGA, vec3(xz * uTileInv.w, 3.0)); B[3] = texture(uGB, vec3(xz * uTileInv.w, 3.0));
  A[4] = texture(uGA, vec3(xz * uTileInv4, 4.0)); B[4] = texture(uGB, vec3(xz * uTileInv4, 4.0));
  // mask breakup: borders between ground types wander
  float j = (gNoise(xz * 0.9) - 0.5) * 0.35 + (gNoise(xz * 3.7) - 0.5) * 0.15;
  vec4 w = clamp(vMix + vec4(j, j * 0.6, -j * 0.5, j * 0.3) * step(0.02, vMix) * step(vMix, vec4(0.98)), 0.0, 1.0);
  float wl = clamp(1.0 - (w.x + w.y + w.z + w.w), 0.0, 1.0);
  // mud look before blending (crust → wet mud by distance to the water, rain)
  vec3 mAlb = A[4].rgb; vec2 mN = B[4].xy * 2.0 - 1.0; float mR = B[4].z, mAO = B[4].w;
  mudLook(mAlb, mN, mR, mAO, A[4].a, vWater.x, uRain, xz);
  // height blend: the higher texel of two overlapping layers wins near the border
  float s0 = A[0].a * 0.6 + wl, s1 = A[1].a * 0.6 + w.x, s2 = A[2].a * 0.6 + w.y, s3 = A[3].a * 0.6 + w.z, s4 = A[4].a * 0.6 + w.w;
  // round 3: a wider window (0.18 -> 0.3) so borders blend over a hand's width instead of a cut line
  float m = max(max(max(s0, s1), max(s2, s3)), s4) - 0.3;
  float b0 = max(s0 - m, 0.0) * step(0.001, wl), b1 = max(s1 - m, 0.0) * step(0.001, w.x), b2 = max(s2 - m, 0.0) * step(0.001, w.y);
  float b3 = max(s3 - m, 0.0) * step(0.001, w.z), b4 = max(s4 - m, 0.0) * step(0.001, w.w);
  float bs = max(b0 + b1 + b2 + b3 + b4, 1e-4);
  b0 /= bs; b1 /= bs; b2 /= bs; b3 /= bs; b4 /= bs;
  gAlb = A[0].rgb * b0 + A[1].rgb * b1 + A[2].rgb * b2 + A[3].rgb * b3 + mAlb * b4;
  // round 3: part of the litter / moss colour from the plain (linear) weights: the moss-litter border fades over the
  // mask ramp instead of switching at one texel height (hard-edged blotches in the dry hero)
  float lw = wl + w.x + 1e-4;
  gAlb = mix(gAlb, (A[0].rgb * wl + A[1].rgb * w.x) / lw, 0.4 * clamp((b0 + b1) * 1.2, 0.0, 1.0) * clamp(lw * 1.5, 0.0, 1.0));
  vec2 nxy = (B[0].xy * 2.0 - 1.0) * b0 + (B[1].xy * 2.0 - 1.0) * b1 + (B[2].xy * 2.0 - 1.0) * b2 + (B[3].xy * 2.0 - 1.0) * b3 + mN * b4;
  gRough = B[0].z * b0 + B[1].z * b1 + B[2].z * b2 + B[3].z * b3 + mR * b4;
  gAO = B[0].w * b0 + B[1].w * b1 + B[2].w * b2 + B[3].w * b3 + mAO * b4;
  // macro variation (no visible tiling at distance)
  float mac = gNoise(xz * 0.21) * 0.6 + gNoise(xz * 0.67) * 0.4;
  gAlb *= 0.8 + 0.4 * mac;
  // wet band near the water (height above the surface) and rain; the creek bed is fully wet. Round 2 (critic: the
  // ground reads dry in rain): the low ground near the creek is soaked under rain (dark, a water film, roughness ~0.3)
  // and water stands in puddles where the ground is flat and low and the layer height is low (between pebbles, in
  // ruts); higher ground only darkens (porous) and keeps a matte surface.
  vec3 N = normalize(vGN);
  float gH = A[0].a * b0 + A[1].a * b1 + A[2].a * b2 + A[3].a * b3 + A[4].a * b4;
  float bank = 1.0 - smoothstep(0.02, 0.32 + 0.12 * gNoise(xz * 2.3), vWater.y);
  float low = 1.0 - smoothstep(0.25, 1.1 + 0.5 * gNoise(xz * 0.8), vWater.y);
  // round 3: moss darkens in rain like the rest (it stayed bright and read as lit from below in the trough view)
  float rainWet = uRain * mix(0.45 + 0.35 * N.y, 1.0, low) * (1.0 - b1 * 0.15);
  float wet = clamp(max(bank, rainWet) * (1.0 - b4), 0.0, 1.0);
  gAlb *= mix(1.0, 0.5, wet);
  float film = 1.0 - smoothstep(0.0, 0.06, vWater.y);           // a water film only right at the water line
  gAlb *= mix(1.0, 0.85, wet * b3);                               // wet silt goes darker brown rather than shiny
  gRough = mix(gRough, mix(0.5, 0.58, b0 + b1), wet * 0.75);
  float soak = uRain * low * (1.0 - b4) * (1.0 - 0.6 * b1);
  gRough = mix(gRough, 0.3, soak);
  gAlb *= mix(1.0, 0.82, soak);
  float pud = uRain * low * (1.0 - b4) * smoothstep(0.965, 0.99, N.y)
            * (1.0 - smoothstep(0.36, 0.44, gH - 0.06 * gNoise(xz * 1.3)));
  gAlb *= mix(1.0, 0.6, pud);
  gRough = mix(gRough, 0.05, pud);
  nxy *= 1.0 - 0.9 * pud;                                         // standing water is flat
  gRough = mix(gRough, 0.28, film * (1.0 - b4));
  // round 5 (light critic: the ground in front of the shed reads dry in rain): the trampled ground before the open front
  // and the eave drip line, and low hollows anywhere, soak under rain (darker, roughness ~0.3) and hold standing water in
  // patches (mirror-like, flat), so they carry the forge's warm spill and the sky. Packed earth holds water best.
  {
    float area = uRain * clamp(max(vWet.x, vWet.y), 0.0, 1.0) * (1.0 - b4);
    gAlb *= mix(1.0, 0.7, area);
    gRough = mix(gRough, 0.3, area);
    float pn = gNoise(xz * 0.9 + 4.1) * 0.6 + gNoise(xz * 2.7 + 1.7) * 0.3 + gNoise(xz * 7.3) * 0.1;
    float pf = area * smoothstep(0.6, 0.68, pn + 0.22 * vWet.y + 0.1 * vWet.x * (0.4 + b2) - 0.25 * (gH - 0.4))
             * smoothstep(0.95, 0.985, N.y);
    gAlb *= mix(1.0, 0.6, pf);
    gRough = mix(gRough, 0.06, pf);
    nxy *= 1.0 - 0.92 * pf;
  }
  // contact: darker and damper within ~0.1-0.4 m of what stands on the ground (shed walls and kerb, trough, flume posts,
  // spring box, boulder), soft falloff with a wandering edge; mostly on the indirect light (gAO), a little on albedo
  {
    float cj = 0.75 + 0.5 * gNoise(xz * 6.1), c = 0.0;
    for (int i = 0; i < CONTACT_N; i++) {
      vec2 dp = xz - uCB[i].xy, cs = uCR[i].xy;
      vec2 lp = vec2(dp.x * cs.x - dp.y * cs.y, dp.x * cs.y + dp.y * cs.x);
      vec2 q = abs(lp) - uCB[i].zw;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      float f = 1.0 - smoothstep(-0.03, uCR[i].z * cj, d);
      c = max(c, uCR[i].w * f * f);
    }
    vec2 dp = xz - uCE.xy;
    vec2 lp = vec2(dp.x * uCEr.x - dp.y * uCEr.y, dp.x * uCEr.y + dp.y * uCEr.x);
    float de = (length(lp / uCE.zw) - 1.0) * min(uCE.z, uCE.w);
    float fe = 1.0 - smoothstep(-0.1, 0.5 * cj, de);
    c = max(c, 0.75 * fe * fe);
    gAO *= 1.0 - 0.85 * c;
    gAlb *= 1.0 - 0.4 * c;
    gRough = mix(gRough, max(gRough - 0.2, 0.35), c * (1.0 - b4));
  }
  // tangent frame of the xz mapping: T = +x, B = +z projected on the surface
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
  vec3 Bt = cross(T, N);
  float nz = sqrt(max(0.0, 1.0 - dot(nxy, nxy)));
  gNW = normalize(T * nxy.x + Bt * nxy.y + N * max(nz, 0.2));
}
`;

export function create(ctx) {
  const { THREE, layout, scene } = ctx;
  const T = layout.terrain, C = layout.creek, MB = layout.mudbank, PAD = T.pad;

  // ---- grid ----------------------------------------------------------------------------------------------------
  const b = T.bounds;
  const xs = axis(b.x0, b.x1, -15, 12, 0.24, 1.2), zs = axis(b.z0, b.z1, -4.5, 13, 0.2, 1.2);
  const nx = xs.length, nz = zs.length, nv = nx * nz;
  const pos = new Float32Array(nv * 3), mix = new Float32Array(nv * 4), water = new Float32Array(nv * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = xs[i], z = zs[j];
    const y = T.height(x, z);
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    const n = C.nearest(x, z);
    water[k * 2] = n.edge; water[k * 2 + 1] = y - C.waterY;
    // silt: creek bed and lower bank
    const jit = (vn(x * 0.8, z * 0.8, 3) - 0.5) * 0.5;
    const silt = 1 - smoothstep(0.2, 0.95, n.edge + jit);
    // mud bank: along the near bank between x0 and x1, from inside the water line up to outerEdge
    let mud = 0;
    if (n.side < 0) {
      const xj = x + (vn(x * 0.6, z * 0.6, 5) - 0.5) * 1.2, ej = n.edge + (vn(x * 1.1, z * 1.1, 6) - 0.5) * 0.5;
      mud = smoothstep(MB.x0 - 0.3, MB.x0 + 0.7, xj) * (1 - smoothstep(MB.x1 - 0.7, MB.x1 + 0.3, xj))
        * smoothstep(MB.innerEdge - 0.45, MB.innerEdge + 0.15, ej) * (1 - smoothstep(MB.outerEdge - 0.45, MB.outerEdge + 0.15, ej));
    }
    // packed earth: paths and the trampled strip in front of the shed and to the trough
    const pd = pathDistance(x, z) + (vn(x * 1.4, z * 1.4, 7) - 0.5) * 0.3;
    let path = 1 - smoothstep(-0.1, 0.35, pd);
    // trampled apron in front of the shed and the pad: soft borders (0.5 m smoothstep, ±0.18 m noise on the edge) so the
    // forge spill at night does not outline a rectangle (round 2, B5 via lead)
    const fj = (vn(x * 1.3, z * 1.3, 11) - 0.5) * 0.35;
    const box = (x0, x1, z0, z1, w) => smoothstep(x0 - w, x0 + w, x + fj) * (1 - smoothstep(x1 - w, x1 + w, x - fj))
      * smoothstep(z0 - w, z0 + w, z + fj) * (1 - smoothstep(z1 - w, z1 + w, z - fj));
    const front = box(PAD.x0 + 0.6, PAD.x1 - 0.2, 1.6, PAD.z1 + 0.2, 0.25);
    const inPad = box(PAD.x0, PAD.x1, PAD.z0, PAD.z1, 0.15);
    path = Math.max(path, front * 0.85, inPad * (0.45 + 0.3 * vn(x * 0.9, z * 0.9, 8)));
    // moss: patches on the far bank, behind the shed and on the forest floor, never on paths or the wet band
    const shade = n.side > 0 ? 0.18 : z < -3.5 ? 0.15 : 0;
    // round 3 (critic: hard-edged camouflage blotches in the dry state): a wide ramp, so the moss thins out over ~1-2 m
    let moss = smoothstep(0.4, 0.86, vn(x * 0.35, z * 0.35, 9) * 0.7 + vn(x * 1.3, z * 1.3, 10) * 0.3 + shade);
    const sumHi = silt + mud;
    moss *= (1 - path) * clamp(1 - sumHi * 1.5, 0, 1);
    path *= 1 - mud;
    const siltW = silt * (1 - mud);
    mix[k * 4] = moss; mix[k * 4 + 1] = path * (1 - siltW); mix[k * 4 + 2] = siltW; mix[k * 4 + 3] = mud;
  }
  // ---- round 5: wet ground before the open front (+z) and along the eave drip line; local hollows -----------------------
  const wet = new Float32Array(nv * 2);
  {
    const S = layout.shed, fz = S.z + S.d / 2, dripZ = fz + (S.overhang || 0.45), hx = S.w / 2;
    const K = 4;                                                       // ±4 cells ≈ ±0.9 m on the fine grid
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = xs[i], z = zs[j];
      const nj = (vn(x * 0.7, z * 0.7, 21) - 0.5) * 0.9;
      const xf = smoothstep(-hx - 1.4, -hx + 0.2, x + nj) * (1 - smoothstep(hx - 0.2, hx + 1.4, x - nj));
      const d = z - fz;
      const front = xf * smoothstep(0.05, 0.45, d) * (1 - smoothstep(2.6, 4.4, d + nj));
      const xd = smoothstep(-hx - 0.6, -hx - 0.2, x) * (1 - smoothstep(hx + 0.2, hx + 0.6, x));
      const drip = xd * Math.exp(-(((z - dripZ) / 0.2) ** 2));
      wet[k * 2] = Math.max(front, drip);
      let sum = 0, n = 0;
      for (let dj = -K; dj <= K; dj += 2) for (let di = -K; di <= K; di += 2) {
        const ii = clamp(i + di, 0, nx - 1), jj = clamp(j + dj, 0, nz - 1);
        sum += pos[(jj * nx + ii) * 3 + 1]; n++;
      }
      const above = water[k * 2 + 1];
      wet[k * 2 + 1] = above > 0.05 ? smoothstep(0.012, 0.05, sum / n - pos[k * 3 + 1]) : 0;
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let q = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b1 = a + 1, c = a + nx, d = c + 1;
    // split along the shorter diagonal (follows the bank slope better)
    const dy1 = Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]), dy2 = Math.abs(pos[b1 * 3 + 1] - pos[c * 3 + 1]);
    if (dy1 <= dy2) { idx.set([a, c, d, a, d, b1], q); } else { idx.set([a, c, b1, b1, c, d], q); }
    q += 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 4));
  geo.setAttribute('aWater', new THREE.BufferAttribute(water, 2));
  geo.setAttribute('aWet', new THREE.BufferAttribute(wet, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox(); geo.computeBoundingSphere();

  // ---- material ----------------------------------------------------------------------------------------------------
  const arrays = createGroundArrays(THREE, LAYER_NAMES.length);
  const tiles = LAYER_NAMES.map((n) => LAYERS[n].tile);
  const uniforms = {
    uGA: { value: arrays.A }, uGB: { value: arrays.B },
    uTileInv: { value: new THREE.Vector4(1 / tiles[0], 1 / tiles[1], 1 / tiles[2], 1 / tiles[3]) },
    uTileInv4: { value: 1 / tiles[4] },
    uRain: { value: ctx.env.rain },
    uCB: { value: [] }, uCR: { value: [] }, uCE: { value: new THREE.Vector4() }, uCEr: { value: new THREE.Vector2() },
  };
  // ---- contact footprints (round 4) -----------------------------------------------------------------------------------
  {
    const box = (cx, cz, hx, hz, rot, fall, k) => {
      uniforms.uCB.value.push(new THREE.Vector4(cx, cz, hx, hz));
      uniforms.uCR.value.push(new THREE.Vector4(Math.cos(rot), Math.sin(rot), fall, k));
    };
    const S = layout.shed, TR = layout.trough, SP = TR.spout, B = layout.boulder;
    box(S.x, S.z, S.w / 2 + 0.06, S.d / 2 + 0.06, S.rot || 0, 0.4, 0.7);          // walls, kerb along the open front
    box(TR.x, TR.z, TR.w / 2, TR.d / 2, TR.rot, 0.35, 0.75);                     // trough base
    const o = new THREE.Vector3(...SP.outlet), f0 = new THREE.Vector3(...SP.from);
    const xA = o.clone().sub(f0).normalize(), zA = new THREE.Vector3(-xA.z, 0, xA.x).normalize();
    for (const f of [0.06, 0.5, 0.9]) {                                          // trestle posts (as in trough.js)
      const c = f0.clone().lerp(o, f);
      for (const sg of [-1, 1]) box(c.x + zA.x * sg * 0.124, c.z + zA.z * sg * 0.124, 0.03, 0.03, 0, 0.22, 0.7);
    }
    box(f0.x, f0.z, 0.31, 0.31, Math.atan2(-xA.z, xA.x), 0.3, 0.7);              // spring box at the flume head
    // boulder: the ellipsoid (radii 1.22 r, 0.86 r, 1.0 r, yaw 0.55, boulder.js) cut by the ground plane at its centre
    const gy = T.height(B.x, B.z), ry = B.r * 0.86, k = Math.sqrt(Math.max(0.05, 1 - ((gy - B.y) / ry) ** 2));
    uniforms.uCE.value.set(B.x, B.z, B.r * 1.22 * k, B.r * 1.0 * k);
    uniforms.uCEr.value.set(Math.cos(0.55), Math.sin(0.55));
    if (uniforms.uCB.value.length !== 9) ctx.logError('terrain contact', `expected 9 footprints, got ${uniforms.uCB.value.length}`);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const patched = new Set();
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const rep = (src, a, bb, tag) => { if (!src.includes(a)) { ctx.logError('terrain shader', `missing ${tag}`); return src; } patched.add(tag); return src.replace(a, bb); };
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>\n${VERT_DECL}`, 'v-common');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>',
      '#include <begin_vertex>\nvMix = aMix; vWater = aWater; vWet = aWet; vGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = normalize(mat3(modelMatrix) * objectNormal);', 'v-begin');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>\n${FRAG_DECL}`, 'f-common');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <map_fragment>', 'groundEval();\ndiffuseColor.rgb = gAlb;', 'f-map');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;', 'f-rough');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mat3(viewMatrix) * gNW);', 'f-normal');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= gAO;\nreflectedLight.indirectSpecular *= mix(1.0, gAO, 0.7);', 'f-ao');
  };
  mat.customProgramCacheKey = () => 'b1-terrain-v4';
  ctx.materials.register('terrain-ground', mat, ['ground', 'soil', 'stone']);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);
  ctx.claim('terrain', mesh);

  // ---- bake (workers; mudbank.js waits for it before the warm-up) ------------------------------------------------------
  const size = Math.min(512, ctx.quality.bakeSize || 512);
  const state = { mesh, pathDistance, arrays, bakeStats: null, patched, size };
  { let f = 0, h = 0; for (let k = 0; k < nv; k++) { if (wet[k * 2] > 0.5) f++; if (wet[k * 2 + 1] > 0.5) h++; } state.wetVerts = { front: f, hollow: h }; }
  state.bakePromise = bakeGround(THREE, arrays, size).then((s) => { state.bakeStats = s; ctx.requestRender(); return s; });

  ctx.registerWarmup((env) => { uniforms.uRain.value = env.rain; });

  return Object.assign(state, {
    update() { uniforms.uRain.value = ctx.env.rain; },
    check() {
      const inv = [{ name: 'terrainShaderPatched', ok: patched.size === 0 || patched.size === 7, value: patched.size }];
      return { invariants: inv, info: { vertices: nv, triangles: idx.length / 3, grid: [nx, nz], bake: state.bakeStats, wetVerts: state.wetVerts } };
    },
    dispose() { geo.dispose(); mat.dispose(); arrays.A.dispose(); arrays.B.dispose(); },
  });
}
