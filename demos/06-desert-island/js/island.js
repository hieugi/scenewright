// Sand island: analytic heightmap, shore texture (height + signed distance to shore + along-shore coordinate) computed at load
// with a distance transform (8-direction chamfer) on the heightmap itself, and a terrain mesh with a dry / wet sand /
// swash film / foam material (MeshStandardMaterial patched via onBeforeCompile, so it receives Three's shadows, firelight, moonlight).
import * as THREE from 'three';
import { ISLAND, SHORE_TEX, PERSON, FIRE } from './config.js';
import { fbm3 } from './procgen-core.js';
import { COMMON, SKY, SHORE, RIPPLE } from './glsl.js';

const { cx, cz } = ISLAND;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Shore radius by angle: the shoreline is not perfectly round, with a sand spit toward the camera (where the person sits).
export function shoreRadius(th) {
  const dPer = Math.atan2(Math.sin(th - 1.70), Math.cos(th - 1.70));
  return 12.2 + 1.3 * Math.sin(2 * th + 0.7) + 0.8 * Math.sin(3 * th + 2.1) + 0.45 * Math.sin(5 * th + 1.3)
    + 0.25 * Math.sin(9 * th + 0.4) + 3.0 * Math.exp(-((dPer / 0.42) ** 2));
}
/** Terrain height (m) at (x, z). */
export function heightAt(x, z) {
  const u = x - cx, v = z - cz, r = Math.hypot(u, v), th = Math.atan2(v, u);
  const e = shoreRadius(th) - r; // distance inland (approximate)
  const n = fbm3(x * 0.16, 0, z * 0.16, 3, 5) - 0.5;
  let h;
  if (e > 0) {
    h = 0.075 * e + 1.35 * ss(3.5, 11.5, e)
      + 0.55 * Math.exp(-((u + 3) ** 2 + (v + 4) ** 2) / 28) * ss(2, 6, e)   // dune offset toward the back left
      + n * 0.55 * ss(1.5, 5, e) + (fbm3(x * 0.07, 2, z * 0.07, 2, 13) - 0.5) * 0.9 * ss(3, 8, e)
      + 0.10 * Math.exp(-(((e - 3.4) / 0.9) ** 2));   // sand berm built up by high-tide waves
  } else {
    const shelf = Math.max(e, -5) * 0.075, drop = Math.min(e + 5, 0) * 0.85;
    h = shelf + drop + n * 0.25 * ss(0, -3, e);
    h = Math.max(h, -26);
  }
  // shoreline: add a little small-scale noise so the shoreline is not perfectly smooth
  h += (fbm3(x * 0.9, 1, z * 0.9, 2, 9) - 0.5) * 0.05;
  return h;
}

/** Shore texture (height, signed distance, along-shore coordinate) from the heightmap: chamfer distance transform. */
export function buildShoreData() {
  const N = SHORE_TEX.res, S = SHORE_TEX.size, cell = S / N;
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = cx + (i + 0.5) * cell - S / 2, z = cz + (j + 0.5) * cell - S / 2;
    H[j * N + i] = heightAt(x, z);
  }
  // seeds: points on the waterline (h = 0), linearly interpolated between adjacent cells of opposite sign
  const D = new Float32Array(N * N).fill(1e9), PX = new Float32Array(N * N), PZ = new Float32Array(N * N);
  const seed = (k, px, pz) => {
    const i = k % N, j = (k / N) | 0, x = (i + 0.5) * cell, z = (j + 0.5) * cell, d = Math.hypot(px - x, pz - z);
    if (d < D[k]) { D[k] = d; PX[k] = px; PZ[k] = pz; }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, h0 = H[k];
    if (i + 1 < N) { const h1 = H[k + 1]; if ((h0 > 0) !== (h1 > 0)) { const f = h0 / (h0 - h1), px = (i + 0.5 + f) * cell, pz = (j + 0.5) * cell; seed(k, px, pz); seed(k + 1, px, pz); } }
    if (j + 1 < N) { const h1 = H[k + N]; if ((h0 > 0) !== (h1 > 0)) { const f = h0 / (h0 - h1), px = (i + 0.5) * cell, pz = (j + 0.5 + f) * cell; seed(k, px, pz); seed(k + N, px, pz); } }
  }
  // propagate the nearest point (two passes, 8 directions) — each cell keeps the coordinates of the nearest shore point, so the distance is Euclidean
  const relax = (k, kn) => {
    if (D[kn] >= 1e9) return;
    const i = k % N, j = (k / N) | 0, x = (i + 0.5) * cell, z = (j + 0.5) * cell;
    const d = Math.hypot(PX[kn] - x, PZ[kn] - z);
    if (d < D[k]) { D[k] = d; PX[k] = PX[kn]; PZ[k] = PZ[kn]; }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (i > 0) relax(k, k - 1); if (j > 0) relax(k, k - N);
      if (i > 0 && j > 0) relax(k, k - N - 1); if (i + 1 < N && j > 0) relax(k, k - N + 1);
    }
    for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
      const k = j * N + i;
      if (i + 1 < N) relax(k, k + 1); if (j + 1 < N) relax(k, k + N);
      if (i + 1 < N && j + 1 < N) relax(k, k + N + 1); if (i > 0 && j + 1 < N) relax(k, k + N - 1);
    }
  }
  const data = new Float32Array(N * N * 4), half = new Uint16Array(N * N * 4);
  for (let k = 0; k < N * N; k++) {
    const sd = (H[k] > 0 ? -1 : 1) * Math.min(D[k], 60);
    const px = PX[k] - S / 2, pz = PZ[k] - S / 2;
    let a = Math.atan2(pz, px) / (2 * Math.PI) + 0.5;
    data[k * 4] = H[k]; data[k * 4 + 1] = sd; data[k * 4 + 2] = a; data[k * 4 + 3] = 0;
  }
  // along-shore coordinate jumps from 1 to 0 at one angle: kept as is (the shader uses a*3 + sin(a·2π·n), so it is continuous)
  for (let k = 0; k < data.length; k++) half[k] = THREE.DataUtils.toHalfFloat(data[k]);
  const tex = new THREE.DataTexture(half, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  const sample = (x, z) => { // CPU lookup (nearest) for object placement
    const i = Math.max(0, Math.min(N - 1, Math.floor((x - cx + S / 2) / cell))), j = Math.max(0, Math.min(N - 1, Math.floor((z - cz + S / 2) / cell)));
    const k = (j * N + i) * 4; return { h: data[k], d: data[k + 1], a: data[k + 2] };
  };
  return { tex, sample, N, S };
}

export const TERRAIN_FRAG_HEAD = COMMON + SKY + SHORE + RIPPLE + /* glsl */`
uniform vec3 uSandCol;
uniform float uWet, uRain, uAsh, uEmber, uWrack;
uniform vec3 uFirePos, uEmberCol;
varying vec3 vW;
`;

export function buildTerrain(G) {
  const SIZE = 48, SEG = 192;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, 0, cz);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
  }
  geo.computeVertexNormals();
  // per-vertex AO: darker under the palm canopies and around bushes (set once positions are known: G.aoSpots)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let ao = 1;
    for (const s of G.aoSpots) ao *= 1 - s.k * Math.exp(-((x - s.x) ** 2 + (z - s.z) ** 2) / (s.r * s.r));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // drop triangles deep underwater (hidden by the opaque sea): saves cost
  const idx = geo.index.array, keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const y = Math.max(pos.getY(idx[t]), pos.getY(idx[t + 1]), pos.getY(idx[t + 2]));
    if (y > -1.6) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  geo.setIndex(keep);

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const U = G.uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vW = (modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_FRAG_HEAD)
      .replace('#include <color_fragment>', /* glsl */`
#include <color_fragment>
vec4 S_ = shoreAt(vW.xz);
float e_ = -S_.g, a_ = S_.b;
vec4 n1 = nz(vW.xz*0.031), n2 = nz(vW.xz*0.37);
vec3 sand = uSandCol*(0.86 + 0.26*n1.r)*(0.92 + 0.14*n2.a);
sand *= 1.0 + 0.10*ss(0.86, 0.96, nz(vW.xz*1.9).g) - 0.10*ss(0.9, 0.98, nz(vW.xz*1.4 + .5).r);
sand = mix(sand, sand*vec3(1.04, 1.02, 0.97), ss(0.6, 1.8, vW.y));          // dry, sun-bleached dune tops
float wr = ss(0.35, 0.0, abs(e_ - uWrack - (n1.g - .5)*1.2))*ss(0.5, 0.7, nz(vW.xz*0.9).g);
sand = mix(sand, sand*vec3(0.55, 0.5, 0.42), wr*0.55);                       // wrack line (dry seaweed) at the tide edge
vec4 sw = e_ > 0. ? swash(e_, a_) : vec4(1., 0., 1., 1.);
float dk = max(max(sw.w*0.85, sw.z), max(sw.x, uWet));
float shine = max(max(sw.x, sw.z*0.75), uWet*0.28);   // rain: darker sand, only slightly glossy (no white mirror at grazing angles)
sand *= mix(1.0, 0.50, dk);                                             // darker wet sand (pores full of water)
sand = mix(sand, sand*vec3(0.62, 0.80, 0.80), sw.x*0.8);                // thin swash film running up
float fp = nz(vW.xz*0.45 + vec2(uTime*0.01, 0.)).a*0.6 + nz(vW.xz*1.3).r*0.4; // foam breaks into lace streaks, no Worley cells (they look like tiles)
float foamA = clamp(sw.y*(0.55 + 0.9*ss(0.15, 0.55, fp)), 0., 1.);
sand = mix(sand, vec3(0.80, 0.82, 0.80), foamA*(e_ > 0. ? 1. : 0.));
if (e_ < 0.) sand *= vec3(0.55, 0.62, 0.58)*(0.9 + 0.2*n2.g);           // underwater: algae, wet
float rf = length(vW.xz - uFirePos.xz);
float ash = ss(1.05, 0.40, rf + (n2.r - .5)*0.3)*uAsh;
sand = mix(sand, vec3(0.05, 0.045, 0.04)*(0.7 + 0.6*n2.g), ash);
diffuseColor.rgb *= sand;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);
float shine_ = shine*(1. - uClay);
`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.10, shine_);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
#include <normal_fragment_maps>
{ vec2 rp = rainRipple(vW.xz, uTime, uRain*ss(40., 15., length(vW - cameraPosition)))*0.6;
  normal = normalize(normal + (viewMatrix*vec4(rp.x, 0., rp.y, 0.)).xyz); }
`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
#include <emissivemap_fragment>
{ vec3 Vw = normalize(cameraPosition - vW);
  vec3 Nw = normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 Rw = reflect(-Vw, Nw); Rw.y = max(Rw.y, 0.03);
  float F = 0.02 + 0.98*pow(clamp(1. - dot(Nw, Vw), 0., 1.), 5.);
  totalEmissiveRadiance += skyGrad(normalize(Rw))*F*shine_*0.9;
  float core = ss(0.42, 0.05, rf);
  float glow = pow(nz(vW.xz*3.1 + vec2(0., uTime*0.05)).r, 2.)*(0.6 + 0.4*sin(uTime*1.7 + n2.r*9.));
  totalEmissiveRadiance += uEmberCol*uEmber*core*glow*(1. - uClay); }
`);
  };
  mat.customProgramCacheKey = () => 'terrain1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

export { PERSON, FIRE };
