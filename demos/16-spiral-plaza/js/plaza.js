// Spiral Plaza: ground. The sandstone paving bakes ONE surface tile in code (grain, bedding, speckle, faint stains;
// periodic so it wraps) and samples it with hex-tiling (scenewright-materials recipes/hex-tiling.md, Mikkelsen 2022),
// so no stain repeats on a grid. The flags themselves (running courses of irregular lengths, thin dark joints, worn
// edges, per-flag colour), the kerb band along the plaza edge and the ring of flags round the plinth are computed in
// their own plaza coordinates and laid over that base: scrambling joints would be the tell. ?hex=0 samples the tile
// plainly, for comparison. Fields, the two avenue roads, the plinth and the far hills are here too.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, patchStandard, PLAZA_HALF, PLAZA_TOP, STEP_H, STEP_D, BORDER_W, PLINTH_R, PLINTH_TOP, AVE } from './common.js';

// ---- bake the sandstone tile (periodic value noise, integer hash) -----------------------------------------------------
function hashU(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function pnoise(x, y, period, s) {          // periodic value noise, period in lattice cells
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (i, j) => hashU(((xi + i) % period + period) % period, ((yi + j) % period + period) % period, s);
  return (w(0, 0) * (1 - ux) + w(1, 0) * ux) * (1 - uy) + (w(0, 1) * (1 - ux) + w(1, 1) * ux) * uy;
}
export function bakeSandstone(N = 512) {
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let fb = 0, a = 0.5;
    for (let o = 0; o < 5; o++) { const p = 8 << o; fb += a * pnoise(u * p, v * p, p, 3 + o); a *= 0.5; }
    // sandstone grain: isotropic fine noise (no directional bedding, which read as wood grain), plus pin-point speckle
    const fine = pnoise(u * 128, v * 128, 128, 31), speck = hashU(x, y, 5), stain = pnoise(u * 4, v * 4, 4, 9);
    const base = [0.80, 0.745, 0.56];
    let k = 0.88 + 0.16 * fb + 0.07 * (fine - 0.5);
    if (speck > 0.985) k *= 0.72; else if (speck < 0.012) k *= 1.12;
    k *= 1 - 0.12 * Math.max(0, stain - 0.62) / 0.38;
    const warm = 0.025 * (pnoise(u * 6, v * 6, 6, 13) - 0.5);
    const c = [base[0] * k + warm, base[1] * k, base[2] * k - warm];
    const i = (y * N + x) * 4;
    for (let j = 0; j < 3; j++) data[i + j] = Math.round(Math.min(Math.max(c[j], 0), 1) * 255);
    data[i + 3] = Math.round(Math.min(Math.max(fb, 0), 1) * 255);    // alpha: roughness / wear variation
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}

// ---- hedgerow grid of the field parcels (shared by the field shader and the hedge instances); no parcel within
// FIELD.clear metres of an avenue axis or near the plaza
export const FIELD = { ox: 13, oz: 7, cx: 95, cz: 70, clear: 40, reach: 950 };

// ---- gentle swells of the fields, zero within ~70 m of the plaza and of both avenues (nothing stands on them) ------------
export function swellY(x, z) {
  const dA = z < 0 ? Math.abs(x) : Math.hypot(x, z), dB = x > 0 ? Math.abs(z) : Math.hypot(x, z);
  const d = Math.min(dA, dB), t = Math.min(Math.max((d - 70) / 230, 0), 1), mask = t * t * (3 - 2 * t);
  const n = Math.sin(x * 0.0041 + 1.3) * Math.cos(z * 0.0033 - 0.7) + 0.5 * Math.sin((x + z) * 0.0071 + 2.1) + 0.6 * pnoise(x / 260, z / 260, 4096, 17);
  return mask * 7.5 * n;
}

// ---- paving shader ------------------------------------------------------------------------------------------------
const PAVE_HEAD = /* glsl */ `
uniform sampler2D uTile;
uniform float uHex;
void triGrid(vec2 uv, out vec3 w, out ivec2 v0, out ivec2 v1, out ivec2 v2) {
  vec2 s = vec2(uv.x - 0.57735027 * uv.y, 1.15470054 * uv.y);
  ivec2 b = ivec2(floor(s)); vec2 f = fract(s); float z = 1.0 - f.x - f.y;
  if (z > 0.0) { w = vec3(z, f.y, f.x); v0 = b; v1 = b + ivec2(0, 1); v2 = b + ivec2(1, 0); }
  else { w = vec3(-z, 1.0 - f.y, 1.0 - f.x); v0 = b + ivec2(1, 1); v1 = b + ivec2(1, 0); v2 = b + ivec2(0, 1); }
}
vec4 hexSample(vec2 uv, ivec2 v, vec2 dx, vec2 dy, float rot) {
  vec2 h = hash22u(v); float a = 6.2831853 * rot * (h.x - 0.5);
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  return textureGrad(uTile, R * uv + h * 7.31, R * dx, R * dy);
}
vec4 hexTile(vec2 uv, vec2 dx, vec2 dy, float cells, float rot, float sharp) {
  vec3 w; ivec2 v0, v1, v2; triGrid(uv * cells, w, v0, v1, v2);
  vec4 c0 = hexSample(uv, v0, dx, dy, rot), c1 = hexSample(uv, v1, dx, dy, rot), c2 = hexSample(uv, v2, dx, dy, rot);
  w = pow(w, vec3(sharp)); w /= w.x + w.y + w.z;
  return c0 * w.x + c1 * w.y + c2 * w.z;
}
// course heights cycle (metres): 7 courses summing to 5.3, so no short repeat reads as a grid
float courseH(int k) { return k == 0 ? 0.9 : k == 1 ? 0.6 : k == 2 ? 0.8 : k == 3 ? 0.7 : k == 4 ? 1.0 : k == 5 ? 0.55 : 0.75; }
// running courses along x: returns (distance to nearest joint, flag id hash, x and z inside the flag 0..1)
vec4 flags(vec2 p, out float id) {
  float cyc = floor(p.y / 5.3), lz = p.y - cyc * 5.3, z0 = 0.0, h = 0.9; int k = 0;
  for (int j = 0; j < 7; j++) { h = courseH(j); k = j; if (lz < z0 + h || j == 6) break; z0 += h; }
  int course = int(cyc) * 7 + k;
  float L = 0.95 + 0.75 * hash12u(ivec2(course, 57)), off = hash12u(ivec2(course, 91)) * L;   // flag length per course
  float bx = (p.x + off) / L, i0 = floor(bx);
  float j0 = (hash12u(ivec2(int(i0), course)) - 0.5) * 0.5, j1 = (hash12u(ivec2(int(i0) + 1, course)) - 0.5) * 0.5;
  float a = i0 + j0, b = i0 + 1.0 + j1, fid = i0;
  if (bx < a) { b = a; fid = i0 - 1.0; a = i0 - 1.0 + (hash12u(ivec2(int(i0) - 1, course)) - 0.5) * 0.5; }
  else if (bx > b) { a = b; fid = i0 + 1.0; b = i0 + 2.0 + (hash12u(ivec2(int(i0) + 2, course)) - 0.5) * 0.5; }
  float dx = min(bx - a, b - bx) * L, dz = min(lz - z0, z0 + h - lz);
  id = hash12u(ivec2(int(fid) * 7 + 3, course));
  return vec4(min(dx, dz), id, (bx - a) / (b - a), (lz - z0) / h);
}
`;
const PAVE_MAP = /* glsl */ `
  vec2 P = vLW.xz;
  vec2 dPx = dFdx(P), dPy = dFdy(P);                       // before any branch
  float aa = max(length(dPx), length(dPy));                // metres per pixel
  // the slab's own edge face is the top riser of the steps: shaded darker, deepest at its foot
  float paveSide = 1.0 - step(0.5, abs(normalize(cross(dFdx(vLW), dFdy(vLW))).y));
  vec2 tuv = P / 2.3;
  vec4 base = uHex > 0.5 ? hexTile(tuv, dPx / 2.3, dPy / 2.3, 2.0, 0.6, 2.0) : textureGrad(uTile, tuv, dPx / 2.3, dPy / 2.3);
  float edgeDist, id; vec4 fl;
  float r = length(P), m = max(abs(P.x), abs(P.y));
  vec3 tint;
  if (m > ${(PLAZA_HALF - BORDER_W).toFixed(2)}) {
    // kerb band: long stones laid along the edge, greyer and harder
    float along = abs(P.x) > abs(P.y) ? P.y : P.x, across = ${PLAZA_HALF.toFixed(2)} - m;
    float s = along / 1.9, si = floor(s);
    edgeDist = min(min(s - si, si + 1.0 - s) * 1.9, min(across, ${BORDER_W.toFixed(2)} - across));
    id = hash12u(ivec2(int(si), int(sign(P.x) + 3.0 * sign(P.y))));
    tint = vec3(0.93, 0.87, 0.75) * (0.88 + 0.16 * id);
  } else if (r > 7.4 && ((P.y < 0.0 && abs(P.x) < 2.3) || (P.x > 0.0 && abs(P.y) < 2.3))) {
    // processional paths on the two avenue axes, from the lantern ring to each avenue mouth: a paler honey stone in
    // two flags across, laid along the axis, edged by a narrow darker kerb, so the avenues visibly start at the spire
    float along = P.y < 0.0 && abs(P.x) < 2.3 ? -P.y : P.x, lat = P.y < 0.0 && abs(P.x) < 2.3 ? P.x : P.y;
    if (abs(lat) > 1.98) {
      float s = along / 1.3, si = floor(s);
      edgeDist = min(min(s - si, si + 1.0 - s) * 1.3, min(abs(lat) - 1.98, 2.3 - abs(lat)));
      id = hash12u(ivec2(int(si), int(sign(lat)) + 60));
      tint = vec3(0.80, 0.73, 0.62) * (0.9 + 0.12 * id);
    } else {
      float side = step(0.0, lat), s = (along + 0.8 * side) / 1.6, si = floor(s);
      edgeDist = min(min(s - si, si + 1.0 - s) * 1.6, min(abs(lat), 1.98 - abs(lat)));
      id = hash12u(ivec2(int(si), int(side) + 70));
      tint = vec3(1.04, 0.98, 0.86) * (0.92 + 0.14 * id);
    }
  } else if (r < 4.4) {
    // ring of flags round the plinth, in polar coordinates
    float ang = atan(P.y, P.x) / 6.2831853 * 28.0, ai = floor(ang), ring = r < 3.5 ? 0.0 : 1.0;
    float r0 = ring < 0.5 ? ${PLINTH_R.toFixed(2)} : 3.5, r1 = ring < 0.5 ? 3.5 : 4.4;
    edgeDist = min(min(ang - ai, ai + 1.0 - ang) * 6.2831853 * r / 28.0, min(r - r0, r1 - r));
    id = hash12u(ivec2(int(ai), int(ring) + 40));
    tint = vec3(0.96, 0.92, 0.86) * (0.88 + 0.18 * id);
  } else {
    // flags laid 1.45 x the base course plan: larger stones, fewer joints (dense joints read as brick)
    fl = flags(P / 1.45, id);
    edgeDist = fl.x * 1.45;
    // per-flag colour: buff to honey sandstone, modest value spread, no rose
    tint = mix(vec3(1.0, 0.99, 0.92), vec3(1.05, 0.97, 0.78), hash12u(ivec2(int(id * 9973.0), 5))) * (0.85 + 0.25 * id);
  }
  // joints and worn edges, antialiased by the pixel footprint
  // (joints about 2.4 cm wide; at hero distance they stay a visible thin line, fading to their average only when
  // well under a pixel)
  float jw = 0.012;
  float joint = 1.0 - smoothstep(jw - aa * 0.7, jw + aa * 0.7, edgeDist);
  float wear = (1.0 - smoothstep(0.0, 0.06, edgeDist)) * (0.5 + 0.5 * vnoise2(P * 9.0));
  vec3 col = base.rgb * tint;
  col *= 1.0 - 0.16 * wear;
  // placed stains in plaza coordinates (never on a grid)
  float stain = smoothstep(0.62, 0.9, fbm2(P * 0.35 + 3.7));
  col *= 1.0 - 0.12 * stain;
  // contact darkening: round the plinth foot and along the kerb's outer edge (the steps drop away there)
  col *= 1.0 - 0.38 * exp(-max(r - ${(PLINTH_R + 0.05).toFixed(2)}, 0.0) / 0.35) * step(r, ${(PLINTH_R + 2.0).toFixed(2)});
  float near = 1.0 - smoothstep(0.035, 0.11, aa);         // far away the joint is sub-pixel: fade to its average
  col = mix(col, vec3(0.13, 0.11, 0.09), joint * 0.8 * near);
  col *= mix(0.94, 1.0, near);
  col *= mix(1.0, 0.5 * (0.65 + 0.35 * smoothstep(${(PLAZA_TOP - STEP_H).toFixed(2)}, ${PLAZA_TOP.toFixed(2)}, vLW.y)), paveSide);
  diffuseColor.rgb = col;
  sRough = mix(0.78, 0.95, base.a) + 0.05 * joint - 0.05 * wear;
`;

export function createGround(scene, { hex, quality }) {
  const tile = bakeSandstone(quality.tileSize);
  // ---- plaza slab
  const pave = patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }), {
    name: 'paving', uniforms: { uTile: { value: tile }, uHex: { value: hex ? 1 : 0 } }, fragHead: PAVE_HEAD, mapFrag: PAVE_MAP });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(PLAZA_HALF * 2, PLAZA_TOP + 0.1, PLAZA_HALF * 2), pave);
  slab.position.y = (PLAZA_TOP - 0.1) / 2; slab.receiveShadow = true; slab.name = 'plaza';
  scene.add(slab);

  // ---- two shallow steps round the whole plaza: long kerb blocks, darker at the foot of every riser
  const kerbMat = patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }), {
    name: 'kerb', mapFrag: /* glsl */ `
  vec3 P = vLW; float m = max(abs(P.x), abs(P.z));
  float along = abs(P.x) > abs(P.z) ? P.z : P.x;
  float k = floor((m - ${PLAZA_HALF.toFixed(2)}) / ${STEP_D.toFixed(2)});           // which step (0 upper, 1 lower)
  float bl = along / (1.7 + 0.4 * k), bi = floor(bl);
  float id = hash12u(ivec2(int(bi), int(k) + 9 * int(sign(P.x) + 3.0 * sign(P.z))));
  float aa = length(fwidth(P.xz)) + 0.002;
  float joint = 1.0 - smoothstep(0.006, 0.006 + aa, min(bl - bi, bi + 1.0 - bl) * 1.7);
  // the same buff sandstone as the plaza on the treads; the risers (vertical faces) a shade darker and cooler, so the
  // steps read as steps and not as a flat border
  float tread = step(0.5, abs(normalize(cross(dFdx(vLW), dFdy(vLW))).y));
  vec3 col = vec3(0.79, 0.71, 0.57) * (0.92 + 0.1 * id) * (0.92 + 0.12 * fbm2(P.xz * 3.1 + P.y * 7.0));
  col *= mix(vec3(0.5, 0.49, 0.48), vec3(1.0), tread);
  // contact shadow on each tread at the foot of the riser above it, and a lit worn nosing along each tread's edge
  float riser = ${PLAZA_HALF.toFixed(2)} + k * ${STEP_D.toFixed(2)};
  col *= 1.0 - 0.6 * exp(-max(m - riser, 0.0) / 0.16) * tread;
  col *= 1.0 + 0.3 * tread * (1.0 - smoothstep(0.0, 0.1, riser + ${STEP_D.toFixed(2)} - m));
  // the riser darkens toward its foot (ambient occlusion in the corner under the nosing above)
  col *= mix(1.0, 0.65 + 0.35 * smoothstep(-0.14, 0.0, P.y - (${PLAZA_TOP.toFixed(2)} - (k + 1.0) * ${STEP_H.toFixed(2)})), 1.0 - tread);
  col = mix(col, vec3(0.1, 0.085, 0.07), joint * 0.8);
  diffuseColor.rgb = col;
  sRough = 0.86;` });
  const steps = new THREE.Group(); steps.name = 'steps';
  for (let k = 1; k <= 2; k++) {
    const half = PLAZA_HALF + k * STEP_D, top = PLAZA_TOP - k * STEP_H;
    const st = new THREE.Mesh(new THREE.BoxGeometry(half * 2, top + 0.1, half * 2), kerbMat);
    st.position.y = (top - 0.1) / 2; st.receiveShadow = true; steps.add(st);
  }
  scene.add(steps);

  // ---- plinth: two stepped drums of the spire's own pale buff limestone (same albedo as the shaft's ashlar), dressed
  // in blocks with thin joints and a little darker toward the paving, so base and spire read as one stone
  const plinthMat = patchStandard(new THREE.MeshStandardMaterial({ color: 0xd8caab, roughness: 0.82 }), {
    name: 'plinth', mapFrag: /* glsl */ `
  { float ang = atan(vLW.z, vLW.x) / 6.2831853 * 14.0, ai = floor(ang);
    float jv = 1.0 - smoothstep(0.0, 0.03, min(ang - ai, ai + 1.0 - ang));
    float tint = hash12u(ivec2(int(ai), int(floor(vLW.y * 2.0))));
    diffuseColor.rgb *= (0.92 + 0.12 * tint) * (0.93 + 0.12 * fbm2(vec2(ang * 3.0, vLW.y * 4.0)));
    diffuseColor.rgb *= mix(1.0, 0.6, jv) * mix(0.8, 1.0, smoothstep(${PLAZA_TOP.toFixed(2)}, ${(PLAZA_TOP + 0.5).toFixed(2)}, vLW.y)); }` });
  const plinth = new THREE.Group(); plinth.name = 'plinth';
  const d1 = new THREE.Mesh(new THREE.CylinderGeometry(PLINTH_R, PLINTH_R + 0.05, 0.45, 48), plinthMat);
  d1.position.y = PLAZA_TOP + 0.225;
  const d2 = new THREE.Mesh(new THREE.CylinderGeometry(PLINTH_R - 0.55, PLINTH_R - 0.5, PLINTH_TOP - PLAZA_TOP - 0.45, 48), plinthMat);
  d2.position.y = PLAZA_TOP + 0.45 + (PLINTH_TOP - PLAZA_TOP - 0.45) / 2;
  for (const m of [d1, d2]) { m.castShadow = true; m.receiveShadow = true; plinth.add(m); }
  scene.add(plinth);

  // ---- fields + avenue roads: one subdivided sheet with gentle swells away from the plaza and the avenues
  const fieldMat = patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0 }), {
    name: 'fields', mapFrag: /* glsl */ `
  vec2 P = vLW.xz;
  float fw = length(fwidth(P));                                 // metres per pixel: fine detail fades before it aliases
  float fine = mix(1.0, 0.8 + 0.4 * vnoise2(P * 0.7), 1.0 - smoothstep(0.08, 0.5, fw));
  // field parcels: dry grass, green meadow and ochre stubble in large soft patches
  float pa = fbm2(P * 0.0045 + 1.7), pb = fbm2(P * 0.017 + 8.3);
  vec3 dry = vec3(0.34, 0.28, 0.13), green = vec3(0.15, 0.20, 0.075), stub = vec3(0.40, 0.32, 0.18);
  vec3 grass = mix(mix(green, dry, smoothstep(0.38, 0.62, pa)), stub, smoothstep(0.58, 0.72, pb) * 0.7);
  // field parcels on the hedgerow grid (the same grid as the hedges): each parcel its own crop, so the middle ground
  // is a patchwork, not one khaki sheet; ploughed parcels carry furrows that fade before they alias
  { vec2 g = (P + vec2(${FIELD.ox.toFixed(1)}, ${FIELD.oz.toFixed(1)})) / vec2(${FIELD.cx.toFixed(1)}, ${FIELD.cz.toFixed(1)});
    ivec2 gc = ivec2(floor(g)); float pk = hash12u(gc + ivec2(31, 17)), pv = hash12u(gc + ivec2(5, 91));
    vec3 crop = pk < 0.3 ? vec3(0.13, 0.19, 0.07) : pk < 0.55 ? vec3(0.42, 0.33, 0.15) : pk < 0.78 ? vec3(0.33, 0.29, 0.12) : vec3(0.23, 0.15, 0.09);
    float furrow = pk >= 0.78 ? 0.85 + 0.3 * abs(fract(P.x / 1.4 + 0.5 * pv) - 0.5) * (1.0 - smoothstep(0.15, 0.6, fw)) + 0.15 * smoothstep(0.15, 0.6, fw) : 1.0;
    float dA = P.y < -20.0 ? abs(P.x) : 1e4, dB = P.x > 20.0 ? abs(P.y) : 1e4, dPz = max(abs(P.x), abs(P.y)) - 10.0;
    float inGrid = smoothstep(${(FIELD.clear - 10).toFixed(1)}, ${FIELD.clear.toFixed(1)}, min(min(dA, dB), dPz));
    grass = mix(grass, mix(grass, crop * (0.9 + 0.2 * pv) * furrow, 0.75), inGrid); }
  grass *= (0.88 + 0.24 * fbm2(P * 0.08)) * fine;
  // avenue roads: warm packed gravel, slightly darker wheel tracks
  float ra = step(P.y, -${PLAZA_HALF.toFixed(1)}) * (1.0 - smoothstep(${AVE.roadHalf.toFixed(2)} - 0.3, ${AVE.roadHalf.toFixed(2)} + 0.3, abs(P.x)));
  float rb = step(${PLAZA_HALF.toFixed(1)}, P.x) * (1.0 - smoothstep(${AVE.roadHalf.toFixed(2)} - 0.3, ${AVE.roadHalf.toFixed(2)} + 0.3, abs(P.y)));
  float across = ra > rb ? abs(P.x) : abs(P.y);
  // (rough and dark enough that the shade under the trees stays warm grey-brown, not sky-lavender)
  float pebble = mix(1.0, 0.82 + 0.36 * vnoise2(P * 6.0), 1.0 - smoothstep(0.02, 0.12, fw));
  vec3 gravel = vec3(0.40, 0.32, 0.215) * fine * pebble * (1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.6, abs(across - 1.6))));
  vec3 col = mix(grass, gravel, max(ra, rb));
  // contact darkening at the foot of the lowest step
  float m = max(abs(P.x), abs(P.y));
  col *= 1.0 - 0.4 * exp(-max(m - ${(PLAZA_HALF + 2 * STEP_D).toFixed(2)}, 0.0) / 0.15) * step(${(PLAZA_HALF + 2 * STEP_D - 0.01).toFixed(2)}, m);
  diffuseColor.rgb = col;
  sRough = 1.0;` });
  const fieldGeo = new THREE.PlaneGeometry(9000, 9000, 180, 180);
  fieldGeo.rotateX(-Math.PI / 2);
  { const fp = fieldGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) fp.setY(i, swellY(fp.getX(i), fp.getZ(i)));
    fieldGeo.computeVertexNormals(); }
  const fields = new THREE.Mesh(fieldGeo, fieldMat);
  fields.receiveShadow = true; fields.name = 'fields';
  scene.add(fields);

  // ---- far hills: two ridges; the nearer one darker and cooler, the farther one closer to the haze (aerial perspective).
  // The foot of each ridge is exactly the fog colour, so there is no seam where the fogged fields meet it. A valley
  // opens toward the setting sun so its disc stays visible down to the horizon.
  const sunAz = Math.atan2(-0.94, -0.35);
  const hillMat = (aerial, name) => new THREE.ShaderMaterial({ name,
    uniforms: { uFogColor: U.uFogColor, uFogSun: U.uFogSun, uSunDirF: U.uSunDir, uClay: U.uClay, uAerial: { value: aerial } },
    vertexShader: `varying float vH; varying vec3 vW; void main() { vH = uv.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying float vH; varying vec3 vW; uniform vec3 uFogColor, uFogSun, uSunDirF; uniform float uClay, uAerial;
      void main() { vec3 dir = normalize(vW - cameraPosition); float sa = max(dot(dir, uSunDirF), 0.0); sa *= sa; sa *= sa * sa;
        vec3 haze = uFogColor + uFogSun * sa;
        vec3 body = haze * vec3(0.5, 0.56, 0.65);
        vec3 c = mix(haze, body, (1.0 - uAerial) * smoothstep(0.0, 0.55, vH));
        if (uClay > 0.5) c = vec3(dot(c, vec3(0.2126, 0.7152, 0.0722)));
        gl_FragColor = vec4(c, 1.0); }`, side: THREE.DoubleSide, fog: false });
  const ridge = (R, h0, h1, seed) => {
    const g = new THREE.BufferGeometry(), pos = [], uv = [], idx = [], SEG = 200;
    for (let i = 0; i <= SEG; i++) {
      const a = 2 * Math.PI * i / SEG;
      const valley = 1 - 0.8 * Math.max(0, Math.cos(a - sunAz)) ** 6;
      const h = (h0 + h1 * (0.5 + 0.5 * Math.sin(a * 3 + seed)) * (0.6 + 0.4 * Math.sin(a * 7.7 + 0.4 * seed)) + 0.3 * h1 * Math.sin(a * 17.3 + seed) ** 2) * valley;
      pos.push(R * Math.cos(a), -4, R * Math.sin(a), R * Math.cos(a), h, R * Math.sin(a)); uv.push(i / SEG, 0, i / SEG, 1);
      if (i < SEG) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  };
  const hills = new THREE.Group(); hills.name = 'hills';
  const far = new THREE.Mesh(ridge(3300, 14, 46, 1.3), hillMat(0.64, 'hillsFar')); far.renderOrder = -6;
  const near = new THREE.Mesh(ridge(1500, 12, 40, 4.1), hillMat(0.22, 'hillsNear')); near.renderOrder = -5;   // raised and darker, so it reads
  hills.add(far, near);
  scene.add(hills);

  // ---- hedgerows on the parcel edges and round field trees at some corners: the middle ground between the avenues
  // and the hills. Cheap instanced shapes (two draw calls), lumpy tops, per-instance tint, sky fill like the cypresses.
  const hedgeMat = patchStandard(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), {
    name: 'hedges', uniforms: { uSkyFillH: U.uHemiSky }, fragHead: 'uniform vec3 uSkyFillH;',
    emissiveFrag: 'totalEmissiveRadiance += diffuseColor.rgb * uSkyFillH * (0.4 + 0.3 * max(nW.y, 0.0));' });
  const lumpy = (geo, amp, seed, smooth = false) => {
    const pp = geo.attributes.position, col = [];
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
      const n = pnoise(x * 9 + 40, z * 9 + y * 5 + 40, 4096, seed) - 0.5;
      if (y > -0.45) pp.setXYZ(i, x * (1 + amp * n * 0.4), y + (y > 0 ? amp * n : 0), z * (1 + amp * n * 0.6));
      const sh = 0.75 + 0.5 * (y + 0.5) + 0.4 * n;
      col.push(0.062 * sh, 0.092 * sh, 0.04 * sh);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.deleteAttribute('uv');
    // round shapes: weld the duplicated corners so the normals are smooth (a non-indexed icosahedron shades faceted)
    if (smooth) { geo.deleteAttribute('normal'); geo = mergeVertices(geo, 1e-4); }
    geo.computeVertexNormals();
    return geo;
  };
  const hedgeGeo = lumpy(new THREE.BoxGeometry(1, 1, 1, 10, 1, 1), 0.35, 41);
  const clumpGeo = lumpy(new THREE.IcosahedronGeometry(0.5, 3), 0.25, 43, true);
  const H = [], C = [];
  const keep = (x, z) => {
    const dA = z < -20 ? Math.abs(x) : 1e4, dB = x > 20 ? Math.abs(z) : 1e4, dP = Math.max(Math.abs(x), Math.abs(z)) - 10;
    return Math.min(dA, dB, dP) > FIELD.clear && Math.hypot(x, z) < FIELD.reach;
  };
  const N = Math.ceil(FIELD.reach / Math.min(FIELD.cx, FIELD.cz)) + 1;
  for (let a = -N; a <= N; a++) for (let b = -N; b <= N; b++) {
    const x0 = a * FIELD.cx - FIELD.ox, z0 = b * FIELD.cz - FIELD.oz;
    // the west edge (along z) and the south edge (along x) of parcel (a, b), each in two halves that follow the swells
    for (const [len, along] of [[FIELD.cz, 'z'], [FIELD.cx, 'x']]) {
      if (hashU(a + 500, b + 500, along === 'z' ? 61 : 67) > 0.58) continue;
      for (const h of [0.25, 0.75]) {
        const x = along === 'z' ? x0 : x0 + len * h, z = along === 'z' ? z0 + len * h : z0;
        if (!keep(x, z)) continue;
        const ht = 1.3 + 0.8 * hashU(a, b, h * 8 + 3);
        H.push({ x, z, y: swellY(x, z) + ht * 0.5 - 0.45, len: len * 0.5 + 1, ht, w: 1.3 + 0.6 * hashU(b, a, 5), rot: along === 'z' ? Math.PI / 2 : 0, tone: hashU(a, b, 71) });
      }
    }
    if (hashU(a + 900, b + 900, 73) < 0.4 && keep(x0, z0)) {
      const r = 3 + 3.5 * hashU(a, b, 79);
      C.push({ x: x0 + 3, z: z0 + 2, y: swellY(x0, z0) + r * 0.75, len: r * 2.1, ht: r * 1.7, w: r * 2.0, rot: hashU(a, b, 83) * 6.28, tone: hashU(b, a, 89) });
    }
  }
  const inst = (geo, list, name) => {
    const m = new THREE.InstancedMesh(geo, hedgeMat, Math.max(list.length, 1));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    list.forEach((o, i) => {
      m4.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot), new THREE.Vector3(o.len, o.ht, o.w));
      m.setMatrixAt(i, m4); m.setColorAt(i, c.setRGB(0.8 + 0.45 * o.tone, 0.85 + 0.35 * o.tone, 0.8 + 0.2 * o.tone));
    });
    m.count = list.length; m.castShadow = true; m.receiveShadow = true; m.name = name;
    scene.add(m); return m;
  };
  const hedges = inst(hedgeGeo, H, 'hedgerows'), clumps = inst(clumpGeo, C, 'field-trees');

  return { slab, steps, plinth, fields, hills, hedges, clumps, pave, tile, hexActive: () => (pave.userData.shader?.uniforms.uHex.value ?? (hex ? 1 : 0)) > 0.5 ? 'hex' : 'plain' };
}
