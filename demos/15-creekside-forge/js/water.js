// Creekside Forge: the creek surface (B2 Water). Slow flow ripples, stateless rain rings, the duck's Kelvin wake, a planar
// reflection of sky and banks (three's Reflector camera, our own shading), Schlick Fresnel, and the bed seen through
// shallow water (Beer–Lambert over the path down and back up). Darker under the banks: the scattered body light is
// taken from a wide blur of the reflection (what the water sees above it) and is cut near the banks.
// Recipes: scenewright-procedural rain-rings-stateless, kelvin-wake, ripple-water-reflection; materials glass-liquid.md.
// URL: ?waterrefl=planar|env (default planar; env = analytic sky + bank occlusion, no second scene pass).
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WATER_GLSL, FOG_FACTOR_GLSL, estimateSkyRadiance, makeDuckPath, duckSpeed, wakeHalfAngleDeg, RAIN_CELL } from './water/common.js';

const VERT = /* glsl */ `
uniform mat4 textureMatrix;
attribute vec2 aSV;      // creek coordinates: s along the centreline, v across (m)
attribute vec2 aTan;     // creek tangent (world xz)
attribute vec3 aMisc;    // depth to the bed (m), edge distance (m, < 0 in the water), wet mask (rings allowed)
varying vec4 vReflUv;
varying vec3 vWorld;
varying vec2 vSV, vTan;
varying vec3 vMisc;
#include <fog_pars_vertex>
void main() {
  vReflUv = textureMatrix * vec4(position, 1.0);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vSV = aSV; vTan = aTan; vMisc = aMisc;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform sampler2D tRefl;
uniform float uReflOn, uTime, uRain, uFlowSpeed, uDuckU, uWakeA, uRingGain, uBigGain, uReflCap, uClay, uGray, uHaze;
uniform vec4 uDuck;          // x, z, forward x, forward z
uniform vec3 uSkyRad, uBody, uSigma, uSkyHor, uSkyZen;
uniform vec4 uFLightPos[2];  // forge point lights (xyz, on)
uniform vec3 uFLightCol[2];  // colour × intensity (scene units)
uniform vec4 uOpen;          // shed open front: x0, x1, z of the front plane, top y
varying vec4 vReflUv;
varying vec3 vWorld;
varying vec2 vSV, vTan;
varying vec3 vMisc;
#include <fog_pars_fragment>
${WATER_GLSL}
${FOG_FACTOR_GLSL}
// sky radiance by height h = sin(elevation): the dome's own profile (sky.js), without the cloud deck
vec3 skyAt(float h) {
  float hh = max(h, 0.0);
  return mix(uSkyHor, uSkyZen, smoothstep(-0.02, 0.6, h)) * ((1.0 + 2.0 * hh) / 3.0) * (1.0 + uHaze * exp(-hh / 0.07));
}
vec3 envReflection(vec3 R, vec2 nrm2) {
  // analytic: sky above the bank line, dark bank and trees below it (bank 0.6 m high, tree line ~9 m, 4 m back)
  float rh = max(length(R.xz), 1e-3);
  float c = dot(R.xz / rh, nrm2), v = vSV.y, hw = abs(v) - vMisc.y;
  float dist = c > 0.0 ? (hw - v) / max(c, 0.05) : (hw + v) / max(-c, 0.05);
  dist = clamp(dist, 0.05, 30.0);
  float tanE = max(0.6 / dist, 9.0 / (dist + 4.0));
  float above = smoothstep(-0.04, 0.04, R.y / rh - tanE);
  return mix(uSkyRad * 0.1, skyAt(R.y), above);
}
void main() {
  vec2 p = vWorld.xz;
  float fpx = length(dFdx(p)), fpy = length(dFdy(p));
  float fpm = max(fpx, fpy);
  // rings are round bumps: fade them by the geometric mean of the footprint, not its long (foreshortened) axis, so the
  // rings at the creek distance are not all filtered away by the grazing view (round 4: none visible at half scale)
  float fpr = sqrt(fpx * fpy);
  vec2 nrm2 = vec2(-vTan.y, vTan.x);
  vec2 gsv = flowSlope(vSV, uTime, uFlowSpeed, fpm);
  vec2 g0 = gsv.x * vTan + gsv.y * nrm2;
  g0 += wakeSlope(p, uDuck.xy, uDuck.zw, uDuckU, uWakeA, fpm);
  vec2 gr = (rainSlope(p, uTime, uRain, fpr) * uRingGain + rainSlopeBig(p, uTime, uRain, fpr) * uBigGain) * vMisc.z;
  vec3 N0 = normalize(vec3(-g0.x, 1.0, -g0.y));
  vec3 N = normalize(vec3(-(g0 + gr).x, 1.0, -(g0 + gr).y));
  vec3 V = normalize(cameraPosition - vWorld);
  float cosV = max(dot(N, V), 1e-3);
  float F = fresnelWater(cosV);
  // distance into the water from the waterline (m); a thin dark wet line sits at the waterline itself
  float inW = max(-vMisc.y, 0.0);
  float open = smoothstep(0.0, 0.7, inW);
  float wetLine = 1.0 - smoothstep(0.0, 0.07, inW);
  if (uClay > 0.5) {
    // ?clay=1: no mirror pass; a neutral grey surface lit by the sky (albedo 0.45, Lambert), half transparent
    vec3 cc = vec3(0.45) * dot(uSkyRad, vec3(0.2126, 0.7152, 0.0722)) * mix(0.55, 1.0, open);
    float ca = 0.6;
    gl_FragColor = vec4(cc * ca, ca);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // rings smaller than a pixel are filtered out of N (rainSlope fades them): their slopes become roughness instead
  float unres = uRain * vMisc.z * (1.0 - exp(-pow(fpr / RAIN_CELL * 36.0, 2.0)));
  vec3 R0 = reflect(-V, N0), R = reflect(-V, N);
  vec3 refl, down;
  if (uReflOn > 0.5) {
    vec2 uv0 = vReflUv.xy / vReflUv.w;
    // round 5: the mirror is kept sharp (lod ≤ 0.5): the bank, the reeds and the tree line must read as an image in the
    // water, broken by the ripples (the uv shift), not as an averaged tint
    // the slope taken into the view frame: a facet tilted towards / away from the viewer shifts the image up / down
    vec2 vd = (viewMatrix * vec4(N.x, 0.0, N.z, 0.0)).xy;
    vec2 uv = clamp(uv0 + vd * 0.06, vec2(0.002), vec2(0.998));
    float lod = 0.1 + 0.4 * unres;
    refl = vec3(0.0);
    for (int j = 0; j < 5; j++) {
      vec2 o = vec2(0.0, (float(j) - 2.0) * (0.001 + 0.0025 * unres));   // vertical streaks of grazing reflections
      refl += textureLod(tRefl, clamp(uv + o, vec2(0.002), vec2(0.998)), lod).rgb;
    }
    refl *= 0.2;
    down = textureLod(tRefl, clamp(uv0, vec2(0.002), vec2(0.998)), 6.0).rgb;
  } else {
    refl = envReflection(R0, nrm2);
    down = uSkyRad * 0.6;
  }
  // a NaN or Inf texel in the mirror (from any object) must not reach the frame
  if (any(isnan(refl)) || any(isinf(refl))) refl = uSkyRad * 0.3;
  if (any(isnan(down)) || any(isinf(down))) down = uSkyRad * 0.3;
  refl = min(refl, vec3(60000.0));
  // What a facet sees above the creek corridor: the banks and trees (≈ the mean of the mirror) up to ~15–25°, the open
  // sky above. A ring crest tilted away from the viewer mirrors higher, brighter sky; the trough in front of it mirrors
  // lower (bank, its own dark water). That bright/dark pair is how rain rings read on real water: bent reflections.
  // r5: below ~9° the tilted facet still sees the bank and trees, i.e. the (already shifted) mirror image, not their
  // blurred average: round 5's first try used the average there and every ring darkened the water
  vec3 openSky = mix(refl, skyAt(R.y), smoothstep(0.15, 0.45, R.y));
  float dE = R.y - R0.y;
  refl = mix(refl, openSky, smoothstep(0.02, 0.22, dE));
  refl *= 1.0 - 0.35 * smoothstep(0.02, 0.22, -dE);
  // unresolved rain roughness: the reflection lobe widens (σ ≈ 0.15) and its upper half reaches the open sky
  refl = mix(refl, mix(down, skyAt(R0.y + 0.3), smoothstep(0.15, 0.45, R0.y + 0.3)), 0.3 * unres);
  // under the very edge the bank lip and reeds hide part of what the mirror would show
  refl *= mix(0.45, 1.0, smoothstep(0.0, 0.5, inW));
  // body: light scattered back by the water column; less sky reaches it under the banks
  float sinT2 = (1.0 - cosV * cosV) / (1.333 * 1.333), cosT = sqrt(max(1.0 - sinT2, 1e-3));
  float depth = max(vMisc.x, 0.0);
  vec3 T = exp(-uSigma * depth * (1.0 + 1.0 / cosT));
  float bank = mix(0.2, 1.0, smoothstep(0.05, 1.1, inW));
  vec3 body = uBody * down * bank;
  float Tm = dot(T, vec3(0.3, 0.45, 0.25));
  vec3 col = uReflCap * F * refl + (1.0 - F) * (1.0 - T) * body;
  // forge light glinting on the ripples (GGX, α² = micro + unresolved rain slopes + the source's own angular size).
  // The coal bed lies on the hearth top and cannot be seen from the water; what the water sees is the forge-lit interior
  // framed by the open front, treated as one broad source there. Not under the shed-side bank lip.
  // (round-5 shot at night: a 0.055 lobe gave a wide, dim red smear, not a glitter path; narrower lobe, so the ring
  // facets that face the opening sparkle)
  float a2 = 0.0016 + 0.02 * unres + 0.01;
  for (int k = 0; k < 2; k++) {
    if (uFLightPos[k].w <= 0.0) continue;
    vec3 Ld = uFLightPos[k].xyz - vWorld;
    float d2 = dot(Ld, Ld);
    vec3 L = Ld * inversesqrt(d2);
    float t = (uOpen.z - vWorld.z) / (abs(Ld.z) > 1e-4 ? Ld.z : 1e-4);
    vec3 q = vWorld + Ld * clamp(t, 0.0, 1.0);
    float vis = smoothstep(uOpen.x - 0.05, uOpen.x + 0.25, q.x) * (1.0 - smoothstep(uOpen.y - 0.25, uOpen.y + 0.05, q.x))
              * (1.0 - smoothstep(uOpen.w - 0.3, uOpen.w, q.y)) * step(0.0, t) * step(t, 1.0);
    vis *= vSV.y < 0.0 ? smoothstep(0.1, 0.8, inW) : 1.0;
    vec3 H = normalize(L + V);
    float NoL = max(dot(N, L), 0.0), NoH = max(dot(N, H), 0.0);
    float dd = NoH * NoH * (a2 - 1.0) + 1.0, D = a2 / (3.14159265 * dd * dd);
    float Vis = 0.5 / (NoL * sqrt(cosV * cosV * (1.0 - a2) + a2) + cosV * sqrt(NoL * NoL * (1.0 - a2) + a2) + 1e-4);
    col += vis * D * Vis * fresnelWater(max(dot(H, V), 0.0)) * NoL * uFLightCol[k] / d2;
  }
  float a = 1.0 - (1.0 - F) * Tm;
  // wet line: darkened band at the waterline (no bright seam), keeps some of the bank showing through
  col *= 1.0 - 0.6 * wetLine;
  a = mix(a, max(a, 0.55), wetLine);
  float ff = waterFogFactor();
  #ifdef USE_FOG
    col = (1.0 - ff) * col + ff * fogColor;
    a = 1.0 - (1.0 - ff) * (1.0 - a);
  #endif
  if (uGray > 0.5) col = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function create(ctx) {
  const { THREE, layout } = ctx;
  const C = layout.creek, T = layout.terrain;
  const mode = ctx.params.get('waterrefl') === 'env' ? 'env' : 'planar';
  const SH = layout.shed;

  // ---- ribbon along the centreline, in the Reflector's local frame (x, -z, 0); rotated flat below ----------------
  const DS = 0.5, NJ = 15, MARGIN = 0.8;
  const ns = Math.floor(C.length / DS) + 1;
  const pos = new Float32Array(ns * NJ * 3), sv = new Float32Array(ns * NJ * 2), tan = new Float32Array(ns * NJ * 2);
  const misc = new Float32Array(ns * NJ * 3), depthRaw = new Float32Array(ns * NJ);
  for (let i = 0; i < ns; i++) {
    const s = C.sample(Math.min(i * DS, C.length));
    const half = s.width / 2 + MARGIN;
    for (let j = 0; j < NJ; j++) {
      const v = -half + (2 * half * j) / (NJ - 1);
      const x = s.x + s.nx * v, z = s.z + s.nz * v, k = i * NJ + j;
      pos[k * 3] = x; pos[k * 3 + 1] = -z; pos[k * 3 + 2] = 0;
      sv[k * 2] = s.u; sv[k * 2 + 1] = v; tan[k * 2] = s.tx; tan[k * 2 + 1] = s.tz;
      const d = C.waterY - T.height(x, z);
      depthRaw[k] = d;
      misc[k * 3] = d; misc[k * 3 + 1] = Math.abs(v) - s.width / 2;
    }
  }
  // wet mask, conservative: a vertex allows rings only if it and its neighbours across and along are under water
  const wetAt = (k) => Math.min(1, Math.max(0, (depthRaw[k] - 0.01) / 0.03));
  for (let i = 0; i < ns; i++) for (let j = 0; j < NJ; j++) {
    let w = 1;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const ii = i + di, jj = j + dj; if (ii < 0 || ii >= ns || jj < 0 || jj >= NJ) continue;
      w = Math.min(w, wetAt(ii * NJ + jj));
    }
    misc[(i * NJ + j) * 3 + 2] = w;
  }
  const idx = [];
  for (let i = 0; i < ns - 1; i++) for (let j = 0; j < NJ - 1; j++) {
    const a = i * NJ + j, b = a + 1, c = a + NJ, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSV', new THREE.BufferAttribute(sv, 2));
  geo.setAttribute('aTan', new THREE.BufferAttribute(tan, 2));
  geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 3));
  geo.setIndex(idx);
  { const nrm = new Float32Array(ns * NJ * 3); for (let q = 0; q < ns * NJ; q++) nrm[q * 3 + 2] = 1; geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); }
  // winding: the first triangle's normal must point to local +z (world up after the rotation)
  {
    const a = new THREE.Vector3().fromArray(pos, idx[0] * 3), b = new THREE.Vector3().fromArray(pos, idx[1] * 3), c = new THREE.Vector3().fromArray(pos, idx[2] * 3);
    const n = b.sub(a).cross(c.sub(a));
    if (n.z < 0) { for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; } geo.setIndex(idx); }
  }
  geo.computeBoundingBox(); geo.computeBoundingSphere();

  // ---- material ------------------------------------------------------------------------------------------------
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    tRefl: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, uReflOn: { value: mode === 'planar' ? 1 : 0 },
    uTime: { value: 0 }, uRain: { value: ctx.env.rain }, uFlowSpeed: { value: C.flowSpeed ?? 0.18 },
    uDuck: { value: new THREE.Vector4(0, 0, 0, 1) }, uDuckU: { value: 0.35 }, uWakeA: { value: 0.0016 },
    uRingGain: { value: 3.0 }, uBigGain: { value: 1.0 }, uReflCap: { value: 1.0 },
    uSkyHor: { value: new THREE.Vector3(0.04, 0.05, 0.06) }, uSkyZen: { value: new THREE.Vector3(0.08, 0.09, 0.11) }, uHaze: { value: 0 },
    uFLightPos: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uFLightCol: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uOpen: { value: new THREE.Vector4(-2.2, 2.2, 1.75, 2.3) },
    uClay: { value: ctx.clay ? 1 : 0 }, uGray: { value: ctx.diag === 'gray' ? 1 : 0 },
    uSkyRad: { value: new THREE.Vector3(0.055, 0.068, 0.085) },
    // body scatter (fraction of the light above that the column sends back) and absorption per metre: a forest creek,
    // slightly tea-stained, greener and darker than clear water (physical-values waterClear: 1 m turns blue)
    uBody: { value: new THREE.Vector3(0.05, 0.075, 0.07) }, uSigma: { value: new THREE.Vector3(2.2, 1.45, 1.4) },
  }]);
  const mat = new THREE.ShaderMaterial({
    name: 'creekWater', vertexShader: VERT, fragmentShader: FRAG, uniforms, fog: true, transparent: true, depthWrite: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
  });
  mat.userData.water = true;
  mat.userData.keepInClay = true;      // clay / ?diag=gray handled in the shader (uClay, uGray): never a normal-less clay swap
  ctx.materials.register('creekWater', mat, ['water', 'liquid']);

  // ---- mesh: a Reflector (mirror camera + oblique clip) with our shading -------------------------------------------
  let mesh, rt = null, reflStats = { calls: 0, triangles: 0, w: 0, h: 0, renders: 0 };
  const hideDuring = [];          // objects hidden in the mirror pass (rain streaks register here)
  // Mirror pass budget: the creek mirrors what stands above it seen from below the bank lip: banks, reeds, trees, the
  // shed and the forge glow. Small props inside the shed, the trough and its flume (behind the bank lip, 6 m back),
  // low ground cover (tufts, ferns: hidden by the bank lip) and the forge's sparks / steam never show in the mirror.
  const MIRROR_SKIP_IDS = ['anvil', 'bench', 'rack', 'tray', 'quenchBucket', 'trough', 'spout',
    ...(layout.heroes || []).map((h) => h.id), ...(layout.tools || []).map((t) => t.id)];
  const MIRROR_SKIP_NAMES = new Set(['grassTufts', 'ferns', 'forgeFx', 'forgeSparks', 'quenchSteam', 'shedprops', 'b4rig']);
  const MIRROR_KEEP_IDS = new Set(['door', 'duck']);
  let mirrorSkip = null;
  function buildMirrorSkip() {
    const out = new Set();
    for (const id of MIRROR_SKIP_IDS) for (const o of ctx.claims?.get?.(id) || []) out.add(o);
    ctx.scene.traverse((o) => {
      if (!MIRROR_SKIP_NAMES.has(o.name)) return;
      if (o.name === 'shedprops') { for (const c of o.children) if (!MIRROR_KEEP_IDS.has(c.userData.layoutId) && c.name !== 'door') out.add(c); return; }
      out.add(o);
    });
    for (const o of [...out]) if (MIRROR_KEEP_IDS.has(o.userData.layoutId)) out.delete(o);
    return [...out];
  }
  const scaleFor = () => ({ low: 0.45, med: 0.5, high: 0.6 }[ctx.quality.tier] ?? 0.45);   // r5: 0.33/0.45/0.5 blurred the bank image away
  const size = new THREE.Vector2();
  if (mode === 'planar') {
    renderSize();
    mesh = new Reflector(geo, { textureWidth: size.x, textureHeight: size.y, clipBias: 0.002, multisample: 0 });
    rt = mesh.getRenderTarget();
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    uniforms.textureMatrix.value = mesh.material.uniforms.textureMatrix.value;
    uniforms.tRefl.value = rt.texture;
    mesh.material.dispose();
    mesh.material = mat;
    const inner = mesh.onBeforeRender;
    let lastFrame = -1;
    mesh.onBeforeRender = function (renderer, scene, camera, ...rest) {
      if (camera !== ctx.camera || lastFrame === ctx.time.frame || ctx.clay) return;   // once per frame, main camera only
      lastFrame = ctx.time.frame;
      if (!mirrorSkip) mirrorSkip = buildMirrorSkip();
      const hide = hideDuring.concat(mirrorSkip);
      const vis = hide.map((o) => o.visible);
      hide.forEach((o) => { o.visible = false; });
      const c0 = renderer.info.render.calls, t0 = renderer.info.render.triangles;
      try { inner.call(this, renderer, scene, camera, ...rest); } finally { hide.forEach((o, i) => { o.visible = vis[i]; }); }
      reflStats.calls = renderer.info.render.calls - c0; reflStats.triangles = renderer.info.render.triangles - t0; reflStats.renders++;
    };
    mesh.camera.layers.mask = ctx.camera.layers.mask;
  } else {
    mesh = new THREE.Mesh(geo, mat);
  }
  function renderSize() {
    ctx.renderer.getDrawingBufferSize(size);
    const k = scaleFor();
    size.set(Math.max(64, Math.round(size.x * k)), Math.max(36, Math.round(size.y * k)));
    reflStats.w = size.x; reflStats.h = size.y;
  }
  const onResize = () => { if (!rt) return; renderSize(); rt.setSize(size.x, size.y); };
  window.addEventListener('resize', onResize);
  const offQ = ctx.events.on('quality:changed', onResize);

  mesh.name = 'creekWater';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = C.waterY;
  mesh.renderOrder = 1;
  mesh.castShadow = false; mesh.receiveShadow = false;
  ctx.scene.add(mesh);
  ctx.claim('creek', mesh);
  ctx.registerWarmup(() => { uniforms.uRain.value = ctx.env.rain; });
  if (SH) uniforms.uOpen.value.set(SH.x + (SH.inner?.x0 ?? -SH.w / 2), SH.x + (SH.inner?.x1 ?? SH.w / 2), SH.z + SH.d / 2, SH.eaveY ?? 2.3);
  ctx.events.on('clay', (on) => { uniforms.uClay.value = on ? 1 : 0; });

  // ---- duck pose (shared pure function, same as duck.js) ------------------------------------------------------------
  const U = duckSpeed(layout);
  const duckPath = makeDuckPath(layout, U);
  uniforms.uDuckU.value = U;
  const skyTmp = new THREE.Vector3();
  let skySource = 'default', skyTimer = 0, lightTimer = 0, forgeLights = [];
  const lp = new THREE.Vector3();
  // The forge key (spot, forge.js) lights the interior; seen from the creek the lit interior in the open front is the
  // source. Its intensity as a point source: I = L·A with L = ρ·E/π, E = I_key/d² on the floor and walls (ρ ≈ 0.15,
  // d ≈ 1.7 m) and A ≈ 4 m² of lit interior seen through the opening at low angle ⇒ I ≈ 0.066 · I_key.
  // r5: × 2 for the lit apron in front of the opening (B5's wider spill; wet, ρ ≈ 0.3), seen from the water just
  // below the opening's image, folded into the same source
  const OPEN_SOURCE_K = 2 * 0.15 * 4 / (Math.PI * 1.7 * 1.7);
  function findForgeLights() {
    const out = [];
    ctx.scene.traverse((o) => { if ((o.isSpotLight || o.isPointLight) && /forgeKey/i.test(o.name)) out.push(o); });
    return out.slice(0, 1);
  }

  // ---- ringsOutsideWater: CPU replica of the ring mask against the terrain under each cell ------------------------
  function ringsOutsideWater() {
    let bad = 0, wetCells = 0;
    for (let i = 0; i < ns - 1; i++) for (let j = 0; j < NJ - 1; j++) {
      const k = i * NJ + j;
      for (const [fa, fb] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.5]]) {
        const w00 = misc[k * 3 + 2], w01 = misc[(k + 1) * 3 + 2], w10 = misc[(k + NJ) * 3 + 2], w11 = misc[(k + NJ + 1) * 3 + 2];
        const w = (w00 * (1 - fb) + w01 * fb) * (1 - fa) + (w10 * (1 - fb) + w11 * fb) * fa;
        if (w <= 0.01) continue;
        wetCells++;
        const x = lerp4(pos, k, NJ, fa, fb, 0), z = -lerp4(pos, k, NJ, fa, fb, 1);
        if (T.height(x, z) > C.waterY + 0.005) bad++;
      }
    }
    return { bad, wetCells };
  }
  const rowCheck = ringsOutsideWater();

  function mirrorProbe() {
    if (!rt || ctx.clay) return null;
    try {
      const THREE_ = THREE, w = rt.width, h = rt.height, buf = new Uint16Array(w * h * 4);
      ctx.renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
      const tm = uniforms.textureMatrix.value, cam = ctx.camera, v4 = new THREE_.Vector4(), wp = new THREE_.Vector3(), ndc = new THREE_.Vector3();
      mesh.updateMatrixWorld();
      const hor = uniforms.uSkyHor.value, zen = uniforms.uSkyZen.value;
      const horL = (0.2126 * hor.x + 0.7152 * hor.y + 0.0722 * hor.z) * (1 + uniforms.uHaze.value) / 3, zenL = 0.2126 * zen.x + 0.7152 * zen.y + 0.0722 * zen.z;
      let n = 0, sumM = 0, sumM2 = 0, sumF = 0, sumFM = 0, skyish = 0;
      for (let k = 0; k < ns * NJ; k += 3) {
        wp.set(pos[k * 3], pos[k * 3 + 1], 0).applyMatrix4(mesh.matrixWorld);
        ndc.copy(wp).project(cam);
        if (Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98 || ndc.z > 1) continue;
        v4.set(pos[k * 3], pos[k * 3 + 1], 0, 1).applyMatrix4(tm);
        const u = v4.x / v4.w, v = v4.y / v4.w;
        if (!(u > 0 && u < 1 && v > 0 && v < 1)) continue;
        const i = (Math.floor(v * h) * w + Math.floor(u * w)) * 4;
        const L = 0.2126 * halfToFloat(buf[i]) + 0.7152 * halfToFloat(buf[i + 1]) + 0.0722 * halfToFloat(buf[i + 2]);
        if (!isFinite(L)) continue;
        const dx = cam.position.x - wp.x, dy = cam.position.y - wp.y, dz = cam.position.z - wp.z;
        const cosI = dy / Math.hypot(dx, dy, dz), si = Math.sqrt(Math.max(0, 1 - cosI * cosI)) / 1.333, ct = Math.sqrt(1 - si * si);
        const rs = (cosI - 1.333 * ct) / (cosI + 1.333 * ct), rp = (ct - 1.333 * cosI) / (ct + 1.333 * cosI), F = 0.5 * (rs * rs + rp * rp);
        n++; sumM += L; sumM2 += L * L; sumF += F; sumFM += F * L; if (L > 0.5 * horL) skyish++;
      }
      if (!n) return { samples: 0 };
      return { samples: n, mirrorOverHorizon: +(sumM / n / horL).toFixed(3), meanF: +(sumF / n).toFixed(3),
        reflOverHorizon: +(sumFM / n / horL).toFixed(4), skyishFrac: +(skyish / n).toFixed(3), mirrorCV: +(Math.sqrt(Math.max(0, sumM2 / n - (sumM / n) ** 2)) / Math.max(1e-6, sumM / n)).toFixed(3), mirrorTexels: [w, h], horizonL: +horL.toFixed(4), zenithL: +zenL.toFixed(4) };
    } catch (e) { return { error: String(e && e.message || e) }; }
  }

  return {
    mesh, uniforms, hideDuring, mode,
    /** world y of the water at (x, z): flat at waterY (ripples are normal-only) */
    surfaceY: () => C.waterY,
    update(dt, t) {
      uniforms.uTime.value = t;
      uniforms.uRain.value = ctx.env.rain;
      const d = duckPath.pose(t);
      uniforms.uDuck.value.set(d.x, d.z, d.fx, d.fz);
      // every frame: cheap once lights.js exists, and a dt timer never fires in frozen captures (dt = 0)
      skySource = estimateSkyRadiance(ctx, skyTmp); uniforms.uSkyRad.value.copy(skyTmp); void skyTimer;
      const ls = ctx.modules.lights?.sky;
      if (ls && ls.horC && ls.horC.isColor) {
        uniforms.uSkyHor.value.set(ls.horC.r, ls.horC.g, ls.horC.b); uniforms.uSkyZen.value.set(ls.zenC.r, ls.zenC.g, ls.zenC.b);
        uniforms.uHaze.value = ls.hazeBand || 0;
      } else { uniforms.uSkyHor.value.copy(skyTmp).multiplyScalar(0.6); uniforms.uSkyZen.value.copy(skyTmp).multiplyScalar(1.4); uniforms.uHaze.value = 0; }
      if (ctx.diag === 'gray') for (const k of ['uSkyHor', 'uSkyZen']) { const v = uniforms[k].value, y = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z; v.set(y, y, y); }
      // forge point lights (coal bed glow) for the warm glints on the water; re-found every 60 frames
      if (--lightTimer <= 0) { forgeLights = findForgeLights(); lightTimer = 60; }
      for (let i = 0; i < 2; i++) {
        const o = forgeLights[i], P = uniforms.uFLightPos.value[i];
        if (o && o.visible && o.intensity > 0 && SH) {
          const op = uniforms.uOpen.value;
          P.set(0.5 * (op.x + op.y), (SH.floorY ?? 0) + 0.7, op.z - 0.3, 1);
          uniforms.uFLightCol.value[i].set(o.color.r, o.color.g, o.color.b).multiplyScalar(o.intensity * OPEN_SOURCE_K);
        } else P.w = 0;
      }
    },
    check() {
      const probe = mirrorProbe();
      const inv = [
        { name: 'ringsOutsideWater', ok: rowCheck.bad === 0, value: rowCheck.bad },
        { name: 'wakeHalfAngleDeg', ok: wakeHalfAngleDeg() >= 17 && wakeHalfAngleDeg() <= 22, value: +wakeHalfAngleDeg().toFixed(2) },
      ];
      return {
        invariants: inv,
        info: {
          mode, reflection: { ...reflStats, skipped: mirrorSkip ? mirrorSkip.length : null }, probe, forgeLights: forgeLights.map((o) => o.name), ringSamples: rowCheck.wetCells, rainCellM: RAIN_CELL, duckSpeed: U,
          wakeTransverseWavelengthM: +((2 * Math.PI * U * U) / 9.81).toFixed(4), skySource, verts: ns * NJ, tris: idx.length / 3,
        },
      };
    },
    dispose() {
      window.removeEventListener('resize', onResize); offQ?.();
      ctx.scene.remove(mesh); geo.dispose(); mat.dispose(); rt?.dispose();
    },
  };
}

// Diagnostic: what the mirror shows at the water vertices in view, in units of the sky's horizon radiance, and the
// flat-water Fresnel there (mean, and the reflected term F·mirror). Reads the half-float mirror target once per check.
function halfToFloat(h) {
  const s = (h & 0x8000) >> 15, e = (h & 0x7c00) >> 10, f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

function lerp4(arr, k, NJ, fa, fb, c) {
  const a = arr[k * 3 + c], b = arr[(k + 1) * 3 + c], d = arr[(k + NJ) * 3 + c], e = arr[(k + NJ + 1) * 3 + c];
  return (a * (1 - fb) + b * fb) * (1 - fa) + (d * (1 - fb) + e * fb) * fa;
}
