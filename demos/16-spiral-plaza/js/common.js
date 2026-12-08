// Spiral Plaza: shared uniforms, layout constants and GLSL helpers used by several modules.
// Every hash is integer based (PCG, Jarzynski and Olano 2020); no sine hashes (SCENE-BRIEF.md §6b).
import * as THREE from 'three';

// ---- layout (metres) ---------------------------------------------------------------------------------------------
export const PLAZA_HALF = 30;          // plaza is a 60 x 60 m square centred on the spire
export const PLAZA_TOP = 0.42;         // top of the paving slab; two shallow steps lead down to the fields at y = 0
export const STEP_H = 0.14, STEP_D = 0.75;   // rise and tread of the two steps round the plaza
export const BORDER_W = 1.2;           // kerb band along the plaza edge (own coordinates)
export const PLINTH_R = 2.6;           // spire plinth radius
export const PLINTH_TOP = 1.3;         // spire SDF starts here (world y)
export const LAMP_HEAD_Y = 3.7;        // lantern light centre above its base (posts about 4.2 m tall)
export const LAMP_RANGE = 6.2;         // light range, about a third of the avenue spacing: pools never touch
export const AVE = {                   // avenue lanterns (light pools are computed in closed form from this grid)
  lampSide: 6.5, lampStart: 36, lampStep: 18, lampCount: 80,
  treeSide: 9.5, treeStart: 33, treeStep: 9, treeCount: 160,
  roadHalf: 5.2,
};
// plaza lanterns: 4 on a close ring round the spire on the two avenue axes (they light its foot from below and flank it
// in the hero view instead of standing in front of it; their pools only just meet) + a pair at the middle of each plaza side, in line with the avenue rows where an avenue leaves, so every
// lantern belongs to a figure
export const RING_LAMP_R = 6.4;
export const PLAZA_LAMPS = (() => {
  const out = [];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; out.push([RING_LAMP_R * Math.cos(a), PLAZA_TOP, RING_LAMP_R * Math.sin(a)]); }
  for (const s of [-1, 1]) out.push([s * 6.5, PLAZA_TOP, -27], [27, PLAZA_TOP, s * 6.5]);   // mouths of avenue A (-z) and B (+x)
  for (const s of [-1, 1]) out.push([s * 6.5, PLAZA_TOP, 27], [-27, PLAZA_TOP, s * 6.5]);   // the two closed sides
  return out;
})();
export const groundY = (x, z) => (Math.abs(x) <= PLAZA_HALF && Math.abs(z) <= PLAZA_HALF ? PLAZA_TOP : 0);

// ---- shared uniforms (one object per uniform, shared by reference across materials) -------------------------------
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },      // towards the key light (sun, later moon)
  uSunCol: { value: new THREE.Color(1, 1, 1) },        // key colour x intensity
  uHemiSky: { value: new THREE.Color(0.3, 0.4, 0.6) },  // ambient from the sky dome
  uHemiGround: { value: new THREE.Color(0.2, 0.15, 0.1) },
  uSkyZen: { value: new THREE.Color() }, uSkyMid: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() },
  uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.0007 },
  uLampColor: { value: new THREE.Color(1.0, 0.47, 0.15) },   // about 2700 K, linear
  uFogSun: { value: new THREE.Color(0, 0, 0) },        // extra fog colour toward the sun (forward scattering)
  uLampI: { value: 0 },                                // lantern intensity x on (0 before sunset)
  uPlazaLamps: { value: PLAZA_LAMPS.map(([x, y, z]) => new THREE.Vector3(x, y + LAMP_HEAD_Y, z)) },
  uClay: { value: 0 },
  uWindDir: { value: new THREE.Vector3(0.8, 0, 0.6).normalize() },
};

// ---- GLSL -----------------------------------------------------------------------------------------------------------
export const HASH_GLSL = /* glsl */ `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v;
}
// integer cells may be negative: offset before the uint conversion (negative int -> uint is not portable)
vec3 hash32u(ivec2 p, uint salt) { return vec3(pcg3d(uvec3(uvec2(p + ivec2(1048576)), salt))) * (1.0 / 4294967295.0); }
float hash12u(ivec2 p) { return hash32u(p, 7u).x; }
vec2 hash22u(ivec2 p) { return hash32u(p, 11u).xy; }
vec3 hash33u(ivec3 p) { return vec3(pcg3d(uvec3(p + ivec3(1048576)))) * (1.0 / 4294967295.0); }
float vnoise2(vec2 x) {
  vec2 i = floor(x), f = fract(x); vec2 u = f * f * (3.0 - 2.0 * f); ivec2 c = ivec2(i);
  float a = hash12u(c), b = hash12u(c + ivec2(1, 0)), d = hash12u(c + ivec2(0, 1)), e = hash12u(c + ivec2(1, 1));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}
float fbm2(vec2 x) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise2(x); x = x * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// Lantern light pools in closed form: the 12 plaza lanterns from a uniform array, the avenue lanterns from their grid
// (only the three nearest pairs per avenue matter). Irradiance with inverse square (decay 2) and cosine, windowed to a
// range (a smooth window that fades from the centre), so pools end about a third of the spacing out and never merge;
// the +0.3 softens the singularity at the bulb. Shared by the ground, the paving, trees, lantern posts and the spire,
// so every surface agrees on where the light is.
export const LAMP_GLSL = /* glsl */ `
uniform vec3 uPlazaLamps[12];
uniform vec3 uLampColor;
uniform float uLampI;
// each lantern's pool differs a little: its range by +-9 % and a slight elongation in a direction of its own, both from
// its position (a fract of a dot product, not a sine hash), so no two pools are the same stamped shape
float lampTerm(vec3 p, vec3 n, vec3 l, float R) {
  vec3 d = l - p; float r2 = dot(d, d);
  float hv = fract(dot(l.xz, vec2(0.1031, 0.0713)) + 0.37), ha = 6.2831853 * fract(dot(l.xz, vec2(0.0617, 0.1279)));
  vec2 dh = d.xz * inversesqrt(max(dot(d.xz, d.xz), 1e-4));
  R *= (0.91 + 0.18 * hv) * (1.0 + 0.12 * dot(dh, vec2(cos(ha), sin(ha))));
  // window (1 - q)^2 instead of (1 - q^2)^2: no flat plateau and no rim, the pool fades out gradually from its centre
  // (the 1.8 keeps the brightness under the lamp as it was)
  float q = r2 / (R * R), w = clamp(1.0 - q, 0.0, 1.0);
  return 1.8 * max(dot(n, d), 0.0) * inversesqrt(r2) / (r2 + 0.3) * w * w;
}
float lanternIrrR(vec3 p, vec3 n, float R) {
  if (uLampI <= 0.0) return 0.0;
  float e = 0.0;
  for (int i = 0; i < 12; i++) e += lampTerm(p, n, uPlazaLamps[i], R);
  const float S = ${AVE.lampSide.toFixed(2)}, Z0 = ${AVE.lampStart.toFixed(2)}, DZ = ${AVE.lampStep.toFixed(2)}, NL = ${(AVE.lampCount - 1).toFixed(1)}, H = ${LAMP_HEAD_Y.toFixed(2)};
  if (p.z < -20.0 && abs(p.x) < 60.0) {            // avenue A runs to -z
    float c = clamp(floor((-p.z - Z0) / DZ + 0.5), 0.0, NL);
    for (int k = -1; k <= 1; k++) {
      float z = -(Z0 + DZ * clamp(c + float(k), 0.0, NL));
      e += lampTerm(p, n, vec3(S, H, z), R) + lampTerm(p, n, vec3(-S, H, z), R);
    }
  }
  if (p.x > 20.0 && abs(p.z) < 60.0) {             // avenue B runs to +x
    float c = clamp(floor((p.x - Z0) / DZ + 0.5), 0.0, NL);
    for (int k = -1; k <= 1; k++) {
      float x = Z0 + DZ * clamp(c + float(k), 0.0, NL);
      e += lampTerm(p, n, vec3(x, H, S), R) + lampTerm(p, n, vec3(x, H, -S), R);
    }
  }
  return e * uLampI;
}
float lanternIrr(vec3 p, vec3 n) { return lanternIrrR(p, n, ${LAMP_RANGE.toFixed(2)}); }
`;

// Height fog: exp2 in distance, denser in the low air (so the ground melts into the horizon band while hills and the
// spire stand out), coloured from the sky's horizon texel per time of day plus a warm lobe toward the sun.
export const HEIGHT_FOG_GLSL = /* glsl */ `
#ifdef USE_FOG
  { vec3 fv = vLW - cameraPosition; float fdist = length(fv);
    // exponential height fog (scale height 12 m) averaged along the ray from the camera to the point: thick in the low
    // air near the ground, thin for a ray seen from high up, so the high view keeps the plaza and the fields crisp
    float y0 = max(cameraPosition.y, 0.0) / 12.0, y1 = max(vLW.y, 0.0) / 12.0, dy = y0 - y1;
    float avgE = abs(dy) > 1e-3 ? (exp(-y1) - exp(-y0)) / dy : exp(-y1);
    float hk = 0.35 + 2.3 * avgE;
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * fdist * fdist * hk);
    float sunA = max(dot(fv / max(fdist, 1e-3), uSunDirF), 0.0);
    vec3 fc = fogColor + uFogSun * (sunA * sunA * sunA * sunA * sunA * sunA);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, fogFactor); }
#endif
`;

// Inject world position, lantern pools and clay into a MeshStandardMaterial. `extraFrag` runs in place of
// <map_fragment> and may set diffuseColor and `float sRough` (roughness); vLW is the world position.
// `lampMul` scales the lantern pools on this material (a lantern's own head must not be lit by its own bulb);
// `fogMul` thins the haze on a far landmark (the avenue gates) so it stays a silhouette at 1.5 km.
export function patchStandard(mat, { name, uniforms = {}, vertexHead = '', vertexBegin = '', fragHead = '', mapFrag = null, roughFrag = null, emissiveFrag = '', lampMul = '1.0', fogMul = '1.0' } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLampColor: U.uLampColor, uLampI: U.uLampI, uPlazaLamps: U.uPlazaLamps, uClay: U.uClay, uTime: U.uTime,
      uSunDirF: U.uSunDir, uFogSun: U.uFogSun }, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLW;\nuniform float uTime;\n${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBegin}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 lw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    lw = instanceMatrix * lw;
  #endif
    vLW = (modelMatrix * lw).xyz; }`);
    let fs = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLW;\nuniform float uClay;\nuniform float uTime;\nuniform vec3 uSunDirF, uFogSun;\n${HASH_GLSL}\n${LAMP_GLSL}\n${fragHead}`)
      .replace('#include <fog_fragment>', HEIGHT_FOG_GLSL.replace('fc, fogFactor)', `fc, fogFactor * (${fogMul}))`));
    if (mapFrag) fs = fs.replace('#include <map_fragment>', `float sRough = roughness;\n${mapFrag}`);
    else fs = fs.replace('#include <map_fragment>', '#include <map_fragment>\nfloat sRough = roughness;');
    fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\nif (uClay > 0.5) { diffuseColor.rgb = vec3(0.5); }');
    if (roughFrag) fs = fs.replace('#include <roughnessmap_fragment>', roughFrag);
    else fs = fs.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = uClay > 0.5 ? 0.7 : sRough;');
    fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    totalEmissiveRadiance += diffuseColor.rgb * uLampColor * lanternIrr(vLW, nW) * (${lampMul});
    ${emissiveFrag} }`);
    sh.fragmentShader = fs;
    if (!/vLW = /.test(sh.vertexShader) || !/lanternIrr\(vLW/.test(sh.fragmentShader)) console.warn(`${name}: shader patch did not match (three.js chunk names changed?)`);
    mat.userData.shader = sh;
  };
  mat.customProgramCacheKey = () => `sp-${name}`;
  return mat;
}
