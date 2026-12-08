// Spiral Plaza: the two avenues. Italian cypresses and iron lanterns, instanced, each with two levels. The level is
// chosen per instance by the error it would show in pixels (scenewright-procedural perf.md §3):
//   errorPx = worldError * focalPx / distance,  focalPx = 0.5 * viewportHeightPx / tan(fovY / 2)
// and the near level is used while errorPx >= 1.5 px, so the switch distance scales with the viewport and lens.
// ?lod=m switches at a fixed distance in metres instead, for comparison. Both tree levels share one wind function in
// canonical tree space (and the shadow pass uses it too), so crowns do not jump at the switch.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, patchStandard, AVE, PLAZA_LAMPS, LAMP_HEAD_Y, groundY } from './common.js';

const GATE_ALONG = AVE.treeStart + AVE.treeCount * AVE.treeStep + 25;   // a stone gate closes each avenue

const RMAX = 0.085;                  // crown radius / tree height of the canonical cypress
export const LOD = { treeWorldErr: 0.33, lampWorldErr: 0.12, thresholdPx: 1.5, treeFixedM: 280, lampFixedM: 40 };

function hashU(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1440662683)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise3(x, y, z, s) {          // value noise for the crown lumps
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const h = (i, j, k) => hashU(xi + i + (zi + k) * 1013, yi + j, s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
// flame profile: full near the foot, widest at about a third, tapering to a slightly irregular point
const profile = (u) => (0.62 + 0.38 * Math.sin(Math.PI * 0.5 * Math.min(u / 0.3, 1))) * (u < 0.3 ? 1 : ((1 - u) / 0.7) ** 0.8);

function cypressGeo(radial, rings, lumpy) {
  const pos = [], col = [], idx = [];
  const y0 = 0.035;
  const foliage = [0.048, 0.088, 0.036];          // dark but green (linear albedo)
  for (let j = 0; j <= rings; j++) {
    const u = j / rings, y = y0 + (1 - y0) * u;
    for (let i = 0; i < radial; i++) {
      const a = 2 * Math.PI * i / radial;
      let r = RMAX * profile(u), shade = 1;
      if (lumpy && j < rings) {
        // clumps: low-frequency sprays bulge out, deep notches between them, finer tufts on top
        const n = noise3(Math.cos(a) * 1.8 + 5, y * 9, Math.sin(a) * 1.8 + 5, 7) - 0.5;
        const n2 = noise3(Math.cos(a) * 4.5 + 9, y * 26, Math.sin(a) * 4.5 + 9, 8) - 0.5;
        const clump = Math.sign(n) * Math.abs(2 * n) ** 0.7 * 0.5;
        const amp = 0.42 + 0.45 * u * u;
        r *= 1 + amp * clump + 0.2 * n2;
        shade = 0.6 + 0.8 * (clump + 0.5) * 0.75;      // notches darker, sprays lighter (self-shadowing in the colour)
      }
      const lean = 0.012 * u * u * u;
      pos.push(r * Math.cos(a) + lean, y, r * Math.sin(a));
      const tipWarm = u > 0.85 ? (u - 0.85) / 0.15 : 0;
      col.push(foliage[0] * shade * (1 + 0.6 * tipWarm), foliage[1] * shade * (1 + 0.25 * tipWarm), foliage[2] * shade);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) {
    const a = j * radial + i, b = j * radial + (i + 1) % radial;
    idx.push(a, b, a + radial, b, b + radial, a + radial);
  }
  // bottom cap on its own copy of the lowest ring, so its downward normal does not bend the side normals of that ring
  // (shared vertices lit the foot of every crown as a pale ring, like a pot)
  const c0 = pos.length / 3; pos.push(0, y0, 0); col.push(...foliage.map((x) => x * 0.6));
  for (let i = 0; i < radial; i++) { pos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); col.push(...foliage.map((x) => x * 0.6)); }
  for (let i = 0; i < radial; i++) idx.push(c0, c0 + 1 + (i + 1) % radial, c0 + 1 + i);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  if (lumpy) {                        // dark trunk barely visible at the foot
    const t = new THREE.CylinderGeometry(0.022, 0.03, 0.08, 7, 1, true); t.translate(0, 0.02, 0); t.deleteAttribute('uv');
    const n = t.attributes.position.count; t.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => [0.026, 0.024, 0.021]), 3));
    g = mergeGeometries([g.toNonIndexed(), t.toNonIndexed()]);
  }
  return g;
}

function lanternGeo(detail) {
  const parts = [];
  const add = (geo, glass, tone = 1) => {
    const gg = geo.index ? geo.toNonIndexed() : geo;
    const n = gg.attributes.position.count;
    gg.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => (glass ? [0.12, 0.1, 0.07] : [0.085 * tone, 0.08 * tone, 0.075 * tone])), 3));
    gg.setAttribute('aGlass', new THREE.Float32BufferAttribute(new Array(n).fill(glass ? 1 : 0), 1));
    if (gg.attributes.uv) gg.deleteAttribute('uv');
    parts.push(gg);
  };
  const H = LAMP_HEAD_Y;
  // cast-iron street lantern, about 4.2 m: stepped foot, tapered post with a collar, a four-pane glass head with
  // corner bars, a hipped roof and a finial
  // (head about 0.5 x 0.7 m: big enough to read as a lantern, not a dot, from the far side of the plaza)
  if (detail) {
    add(new THREE.CylinderGeometry(0.24, 0.32, 0.22, 8).translate(0, 0.11, 0), false, 1.15);          // octagonal plinth
    add(new THREE.CylinderGeometry(0.17, 0.24, 0.3, 8).translate(0, 0.37, 0), false, 1.1);
    add(new THREE.TorusGeometry(0.15, 0.035, 6, 12).rotateX(Math.PI / 2).translate(0, 0.55, 0), false, 1.3);
    add(new THREE.CylinderGeometry(0.06, 0.1, H - 1.15, 10, 1, true).translate(0, 0.55 + (H - 1.15) / 2, 0), false);
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10).translate(0, 1.35, 0), false, 1.25);           // collars
    add(new THREE.TorusGeometry(0.085, 0.025, 6, 10).rotateX(Math.PI / 2).translate(0, 1.42, 0), false, 1.3);
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10).translate(0, H - 0.62, 0), false, 1.25);
    add(new THREE.CylinderGeometry(0.21, 0.07, 0.2, 10).translate(0, H - 0.5, 0), false);             // cup under the head
    add(new THREE.BoxGeometry(0.56, 0.05, 0.56).translate(0, H - 0.38, 0), false);
    add(new THREE.BoxGeometry(0.46, 0.66, 0.46).translate(0, H, 0), true);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(new THREE.BoxGeometry(0.05, 0.7, 0.05).translate(0.24 * sx, H, 0.24 * sz), false);
    add(new THREE.BoxGeometry(0.58, 0.05, 0.58).translate(0, H + 0.36, 0), false);
    add(new THREE.ConeGeometry(0.46, 0.36, 4, 1).rotateY(Math.PI / 4).translate(0, H + 0.56, 0), false);
    add(new THREE.CylinderGeometry(0.03, 0.05, 0.16, 6).translate(0, H + 0.8, 0), false);
    add(new THREE.SphereGeometry(0.06, 8, 6).translate(0, H + 0.9, 0), false);
  } else {
    add(new THREE.BoxGeometry(0.4, 0.5, 0.4).translate(0, 0.25, 0), false, 1.1);
    add(new THREE.BoxGeometry(0.14, H - 0.85, 0.14).translate(0, 0.5 + (H - 0.85) / 2, 0), false);
    add(new THREE.BoxGeometry(0.5, 0.7, 0.5).translate(0, H, 0), true);
    add(new THREE.ConeGeometry(0.46, 0.36, 4, 1).rotateY(Math.PI / 4).translate(0, H + 0.53, 0), false);
  }
  return mergeGeometries(parts);
}

// wind: same function for both levels and for the shadow pass (canonical tree space, before the instance transform)
const WIND_HEAD = /* glsl */ `
uniform vec3 uWindDir;
varying float vTreeVar;
vec3 treeWind(vec3 pos) {
  vec3 off = vec3(0.0);
  #ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  vec3 wd = (vec4(uWindDir, 0.0) * instanceMatrix).xyz; wd.y = 0.0;
  wd /= max(length(wd), 1e-6);
  float ph = dot(ip.xz, vec2(0.031, 0.022));               // gusts travel across the rows
  float h = clamp(pos.y, 0.0, 1.0);
  float sway = 0.7 * sin(uTime * 0.85 - ph * 6.0) + 0.3 * sin(uTime * 1.9 - ph * 9.0 + 1.3);
  off = wd * (0.018 * h * h * (0.55 + 0.45 * sway));       // leans with the wind, sways as one mass
  #endif
  return off;
}`;
const WIND_BEGIN = /* glsl */ `
  transformed += treeWind(position);
  #ifdef USE_INSTANCING
  { uvec3 hv = uvec3(uvec2(ivec2(instanceMatrix[3].xz * 10.0) + ivec2(1048576)), 3u) * 1664525u + 1013904223u;
    hv.x += hv.y * hv.z; hv ^= hv >> 16u; hv.x += hv.y * hv.z; vTreeVar = float(hv.x) * (1.0 / 4294967295.0); }
  #else
  vTreeVar = 0.5;
  #endif
`;

function treeMaterial(name) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  return patchStandard(m, { name, uniforms: { uWindDir: U.uWindDir, uSunColT: U.uSunCol, uSkyFillT: U.uHemiSky }, vertexHead: WIND_HEAD, vertexBegin: WIND_BEGIN,
    fragHead: 'varying float vTreeVar;\nuniform vec3 uSunColT, uSkyFillT;',
    lampMul: '2.5',            // dense dark foliage still catches the nearby lanterns: the pools climb the lower crowns
    mapFrag: /* glsl */ `
  diffuseColor.rgb *= mix(vec3(0.74, 0.92, 0.78), vec3(1.22, 1.1, 0.84), vTreeVar);
  { float fw = length(fwidth(vLW));
    float leaf = vnoise2(vec2(vLW.x + vLW.z, vLW.y) * 3.3) * 0.6 + vnoise2(vec2(vLW.x - vLW.z, vLW.y) * 8.1) * 0.4;
    diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * leaf, 1.0 - smoothstep(0.05, 0.3, fw)); }
  sRough = 0.92;`,
    // a little light through the outer sprays at the silhouette, strongest with the sun behind (cheap rim and
    // back-light, no extra pass)
    emissiveFrag: /* glsl */ `
    { vec3 V = normalize(cameraPosition - vLW); float rim = 1.0 - max(dot(nW, V), 0.0); rim *= rim * rim;
      float back = max(dot(-V, uSunDirF), 0.0);
      // with the sun behind the tree the face toward the camera loses its warm fill and the outline gains a bright rim
      totalEmissiveRadiance += diffuseColor.rgb * uSunColT * (0.08 * (1.0 - 0.85 * back) + rim * (0.08 + 0.5 * back * back));
      float daySun = clamp(dot(uSunColT, vec3(0.3)), 0.0, 1.0);
      // sky fill on the sky-facing sprays and the silhouette, so at blue hour a cypress is dark green-blue, not black
      totalEmissiveRadiance += diffuseColor.rgb * uSkyFillT * (0.35 + 0.35 * max(nW.y, 0.0) + 0.6 * rim) * (1.0 + 0.9 * min(uLampI / 7.0, 1.0)) * (1.0 - 0.55 * back * daySun); }` });
}
function treeDepthMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uWindDir = U.uWindDir;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime;\n${WIND_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_BEGIN}`);
  };
  m.customProgramCacheKey = () => 'sp-tree-depth';
  return m;
}
function lanternMaterial(name) {
  // painted cast iron: a dark grey dielectric with a soft sheen (the sun draws highlights along posts and roofs; a
  // half-metal with no environment to reflect read as a black cut-out)
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0 });
  return patchStandard(m, { name, uniforms: { uSkyFillL: U.uHemiSky }, vertexHead: 'attribute float aGlass;\nvarying float vGlass;\nvarying vec3 vLp;', vertexBegin: 'vGlass = aGlass; vLp = position;',
    fragHead: 'varying float vGlass;\nvarying vec3 vLp;\nuniform vec3 uSkyFillL;', mapFrag: 'sRough = mix(0.42, 0.08, vGlass);',
    // the head is lit by the neighbouring lanterns but not by its own bulb (that would blow it out to white)
    lampMul: `smoothstep(0.55, 1.1, abs(vLp.y - ${LAMP_HEAD_Y.toFixed(2)}))`,
    // glass panes: a warm gradient, brightest round the flame just below the middle, deeper amber toward the roof and
    // the frame, never a flat white box
    emissiveFrag: `{ float gy = vLp.y - ${LAMP_HEAD_Y.toFixed(2)} + 0.06, gx = max(abs(vLp.x), abs(vLp.z));
      float core = exp(-gy * gy * 14.0) * (1.0 - 0.5 * smoothstep(0.12, 0.23, gx));
      vec3 amber = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.62, 0.3), core);
      totalEmissiveRadiance += vGlass * uLampColor * amber * uLampI * (0.028 + 0.095 * core);
      // unlit glass in daylight: a faint reflection of the sky, stronger toward grazing angles
      float fr = 1.0 - max(dot(nW, normalize(cameraPosition - vLW)), 0.0);
      totalEmissiveRadiance += vGlass * uSkyFillL * (0.05 + 0.3 * fr * fr * fr) * (1.0 - min(uLampI / 7.0, 1.0)); }` });
}

const GLOW_VS = /* glsl */ `
uniform float uPixelAngle, uFogDensity;
varying vec2 vUv;
varying float vFade;
void main() {
  vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec4 mv = viewMatrix * vec4(c, 1.0);
  float depth = max(-mv.z, 0.1);
  float size = max(2.6, 5.0 * depth * uPixelAngle);         // a soft halo about 2.6 m across, never under about 5 px
  mv.xy += position.xy * size;
  mv.z += 0.3;                                              // in front of the glass box, so it is not hidden by it
  vUv = position.xy * 2.0;
  float fd = uFogDensity * depth;
  vFade = exp(-fd * fd) * (2.6 / size);                     // keep the total energy when the quad grows
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FS = /* glsl */ `
uniform vec3 uLampColor;
uniform float uLampI;
varying vec2 vUv;
varying float vFade;
void main() {
  float r2 = dot(vUv, vUv);
  float g = exp(-r2 * 5.0) * 0.3 + exp(-r2 * 30.0) * 0.6;     // soft warm halo, no white core
  gl_FragColor = vec4(uLampColor * g * uLampI * 0.12 * vFade, 1.0);
}`;

export function createAvenues(scene, { lodMode }) {
  // ---- layout ------------------------------------------------------------------------------------------------------
  const trees = [], lamps = [];
  let s = 1;
  const rnd = () => hashU(s++, 77, 5);
  // planted rows age unevenly: spacing jitter of +-1.6 m, about one tree in twelve missing (never the first few), and
  // a mix of mature and younger trees, so the rows and their shadows do not fall as regular bands
  for (const ave of ['A', 'B']) for (const side of [-1, 1]) for (let j = 0; j < AVE.treeCount; j++) {
    const along = AVE.treeStart + j * AVE.treeStep + (rnd() - 0.5) * (j < 2 ? 0.8 : 3.2), lat = side * AVE.treeSide + (rnd() - 0.5) * 0.08;
    const gap = rnd(), age = rnd(), wv = rnd();
    if (j > 3 && gap < 0.085) continue;
    const [x, z] = ave === 'A' ? [lat, -along] : [along, lat];
    const H = age < 0.18 ? 6.5 + 3 * rnd() : 10 + 7 * rnd(), W = H * (0.7 + 0.5 * wv);
    trees.push({ x, z, y: groundY(x, z), H, W, r: RMAX * W * 1.25, rot: rnd() * Math.PI * 2, leanX: (rnd() - 0.5) * 0.025, leanZ: (rnd() - 0.5) * 0.025, ave });
  }
  for (const ave of ['A', 'B']) for (const side of [-1, 1]) for (let j = 0; j < AVE.lampCount; j++) {
    const along = AVE.lampStart + j * AVE.lampStep, lat = side * AVE.lampSide;
    const [x, z] = ave === 'A' ? [lat, -along] : [along, lat];
    lamps.push({ x, z, y: groundY(x, z), r: 0.3, ave });
  }
  for (const [x, y, z] of PLAZA_LAMPS) lamps.push({ x, z, y, r: 0.3, ave: 'plaza' });

  const mtx = (o, sx, sy, sz, rot) => new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y, o.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(o.leanX || 0, rot, o.leanZ || 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));
  const treeM = new Float32Array(trees.length * 16), lampM = new Float32Array(lamps.length * 16);
  trees.forEach((t, i) => mtx(t, t.W, t.H, t.W, t.rot).toArray(treeM, i * 16));
  lamps.forEach((l, i) => mtx(l, 1, 1, 1, (i % 2) * 0.0).toArray(lampM, i * 16));

  // ---- meshes ------------------------------------------------------------------------------------------------------
  const depthMat = treeDepthMaterial();
  const mk = (geo, mat, n, name, shadow) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.name = name;
    m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
  };
  const tree0 = mk(cypressGeo(16, 30, true), treeMaterial('tree0'), trees.length, 'trees-near', true);
  const tree1 = mk(cypressGeo(6, 6, false), treeMaterial('tree1'), trees.length, 'trees-far', true);
  tree0.customDepthMaterial = depthMat; tree1.customDepthMaterial = depthMat;
  const lamp0 = mk(lanternGeo(true), lanternMaterial('lamp0'), lamps.length, 'lanterns-near', true);
  const lamp1 = mk(lanternGeo(false), lanternMaterial('lamp1'), lamps.length, 'lanterns-far', false);

  const glowGeo = new THREE.PlaneGeometry(1, 1);
  const glowMat = new THREE.ShaderMaterial({ vertexShader: GLOW_VS, fragmentShader: GLOW_FS, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uPixelAngle: { value: 0.001 }, uFogDensity: U.uFogDensity, uLampColor: U.uLampColor, uLampI: U.uLampI } });
  const glow = new THREE.InstancedMesh(glowGeo, glowMat, lamps.length);
  glow.frustumCulled = false; glow.name = 'lantern-glow';
  lamps.forEach((l, i) => new THREE.Matrix4().makeTranslation(l.x, l.y + LAMP_HEAD_Y, l.z).toArray(glow.instanceMatrix.array, i * 16));
  glow.instanceMatrix.needsUpdate = true;
  scene.add(glow);

  // ---- contact shadows: one instanced quad per trunk and post (multiplied into the ground), one draw call -----------
  const decalMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false, uniforms: { uClay: U.uClay },
    vertexShader: `varying vec2 vUv; varying float vFade;
      void main() { vUv = position.xz; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); float d = length(w.xyz - cameraPosition);
        vFade = exp(-d * d * 1.2e-5); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec2 vUv; varying float vFade;
      void main() { float r = length(vUv); float a = 1.0 - smoothstep(0.15, 1.0, r); a *= a;
        gl_FragColor = vec4(vec3(1.0 - 0.5 * a * vFade), 1.0); }` });
  const decalGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const decals = new THREE.InstancedMesh(decalGeo, decalMat, trees.length + lamps.length);
  decals.frustumCulled = false; decals.name = 'contact-shadows'; decals.renderOrder = 1;
  { let k = 0; const m4 = new THREE.Matrix4();
    for (const t of trees) m4.compose(new THREE.Vector3(t.x, t.y + 0.02, t.z), new THREE.Quaternion(), new THREE.Vector3(RMAX * t.W * 1.15, 1, RMAX * t.W * 1.15)).toArray(decals.instanceMatrix.array, 16 * k++);
    for (const l of lamps) m4.compose(new THREE.Vector3(l.x, l.y + 0.02, l.z), new THREE.Quaternion(), new THREE.Vector3(0.65, 1, 0.65)).toArray(decals.instanceMatrix.array, 16 * k++); }
  scene.add(decals);

  // ---- the avenues' destination: a tall stone gate closing each one, a faint silhouette in the haze ------------------
  const gateParts = [];
  for (const ave of ['A', 'B']) {
    const at = (along, lat, y) => (ave === 'A' ? [lat, y, -along] : [along, y, lat]);
    const box = (w, h, d, along, lat, y) => { const g = new THREE.BoxGeometry(ave === 'A' ? w : d, h, ave === 'A' ? d : w); g.translate(...at(along, lat, y)); return g; };
    // a triumphal gate about 60 m tall and 44 m wide: at 1.5 km it is still a clear dark arch in the avenue's view
    for (const s2 of [-1, 1]) {
      gateParts.push(box(10, 46, 9, GATE_ALONG, s2 * 17, 23)); gateParts.push(box(12, 3, 11, GATE_ALONG, s2 * 17, 1.5));
      gateParts.push(box(11.5, 2.5, 10.5, GATE_ALONG, s2 * 17, 47.2));
    }
    gateParts.push(box(44, 9, 9.5, GATE_ALONG, 0, 52.5));
    gateParts.push(box(24, 6, 8, GATE_ALONG, 0, 60));
  }
  const gates = new THREE.Mesh(mergeGeometries(gateParts.map((g) => g.toNonIndexed())),
    patchStandard(new THREE.MeshStandardMaterial({ color: 0x7a6a56, roughness: 0.9 }), { name: 'gates', fogMul: '0.8' }));
  gates.name = 'avenue-gates'; scene.add(gates);

  // ---- LOD by projected pixel error ---------------------------------------------------------------------------------
  const switchDistance = (worldErr, fixedM, camera, heightPx, mode = lodMode) => {
    if (mode === 'm') return fixedM;
    const focalPx = 0.5 * heightPx / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    return worldErr * focalPx / LOD.thresholdPx;
  };
  const last = { x: 1e9, y: 1e9, z: 1e9, h: 0, fov: 0 }, counts = { tree0: 0, tree1: 0, lamp0: 0, lamp1: 0 };
  function assign(list, M, near, far, D, cam, cy) {
    let n0 = 0, n1 = 0;
    const a0 = near.instanceMatrix.array, a1 = far.instanceMatrix.array;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], dx = o.x - cam.x, dz = o.z - cam.z, dy = (o.y + cy(o)) - cam.y;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < D) { a0.set(M.subarray(i * 16, i * 16 + 16), n0 * 16); n0++; }
      else { a1.set(M.subarray(i * 16, i * 16 + 16), n1 * 16); n1++; }
    }
    near.count = n0; far.count = n1;
    near.instanceMatrix.needsUpdate = true; far.instanceMatrix.needsUpdate = true;
    return [n0, n1];
  }
  const treeMid = (t) => t.H * 0.5, lampMid = () => LAMP_HEAD_Y * 0.5;
  function update(camera, heightPx, force = false) {
    const p = camera.position;
    if (!force && Math.abs(p.x - last.x) + Math.abs(p.y - last.y) + Math.abs(p.z - last.z) < 0.5 && heightPx === last.h && camera.fov === last.fov) return;
    last.x = p.x; last.y = p.y; last.z = p.z; last.h = heightPx; last.fov = camera.fov;
    const Dt = switchDistance(LOD.treeWorldErr, LOD.treeFixedM, camera, heightPx);
    const Dl = switchDistance(LOD.lampWorldErr, LOD.lampFixedM, camera, heightPx);
    [counts.tree0, counts.tree1] = assign(trees, treeM, tree0, tree1, Dt, p, treeMid);
    [counts.lamp0, counts.lamp1] = assign(lamps, lampM, lamp0, lamp1, Dl, p, lampMid);
    glowMat.uniforms.uPixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(heightPx, 1);
  }

  function lodReport(camera, heightPx) {
    const full = switchDistance(LOD.treeWorldErr, LOD.treeFixedM, camera, heightPx);
    const half = switchDistance(LOD.treeWorldErr, LOD.treeFixedM, camera, heightPx / 2);
    return { mode: lodMode, viewportHeightPx: heightPx, fov: camera.fov, treeWorldErr: LOD.treeWorldErr, thresholdPx: LOD.thresholdPx,
      treeSwitchM: +full.toFixed(2), treeSwitchHalfHeightM: +half.toFixed(2), ratio: +(half / full).toFixed(4),
      lampSwitchM: +switchDistance(LOD.lampWorldErr, LOD.lampFixedM, camera, heightPx).toFixed(2), counts: { ...counts } };
  }

  // ---- layout checks: overlaps, floating, lanterns inside trees -------------------------------------------------------
  function overlaps({ plazaHalf, ringR }) {
    const out = [];
    const items = [...trees.map((t, i) => ({ kind: 'tree', i, x: t.x, z: t.z, r: t.r, ave: t.ave })),
      ...lamps.map((l, i) => ({ kind: 'lantern', i, x: l.x, z: l.z, r: l.r, ave: l.ave }))];
    for (let a = 0; a < items.length; a++) {
      const A = items[a];
      for (let b = a + 1; b < items.length; b++) {
        const B = items[b], dx = A.x - B.x, dz = A.z - B.z, rr = A.r + B.r;
        if (Math.abs(dx) < rr && Math.abs(dz) < rr && dx * dx + dz * dz < rr * rr) out.push(`${A.kind}${A.i}~${B.kind}${B.i}`);
      }
      if (Math.hypot(A.x, A.z) < ringR + A.r) out.push(`${A.kind}${A.i}~spireBase`);
      const m = Math.max(Math.abs(A.x), Math.abs(A.z));
      const straddles = m + A.r > plazaHalf && m - A.r < plazaHalf;
      if (straddles) out.push(`${A.kind}${A.i}~plazaEdge`);
    }
    return out;
  }
  function placement() {
    let floating = 0, inTree = 0;
    for (const l of lamps) {
      if (Math.abs(l.y - groundY(l.x, l.z)) > 0.01) floating++;
      for (const t of trees) if (Math.hypot(l.x - t.x, l.z - t.z) < t.r + 0.15) { inTree++; break; }
    }
    for (const t of trees) if (Math.abs(t.y - groundY(t.x, t.z)) > 0.01) floating++;
    return { floating, inTree };
  }

  return { trees, lamps, tree0, tree1, lamp0, lamp1, glow, decals, gates, update, lodReport, overlaps, placement, switchDistance };
}
