// rain.js — rain streaks of a fixed screen width, respawned inside the view cone, pooled splash crowns on the quay,
// pavement and roofs, drips from the eave lines. Toggle: event 'toggle' {key:'rain'} and ?rain=0.
// References: scenewright-procedural animation-video.md §7 (spawn in the view cone), lighting-post.md §12 (rain that reads).

const REF_SPEED = 8.5;   // m/s, terminal speed of the reference drop (rainDropAdvance)

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STREAK_VERT = /* glsl */`
attribute vec2 aCorner;      // x: side -1/+1, y: 0 head (lower end), 1 tail
attribute vec3 iHead;
attribute vec4 iTail;        // tail offset (world), alpha
uniform vec2 uResolution;    // buffer pixels (registered)
uniform float uDpr;          // buffer pixels per CSS pixel
uniform vec4 uWarm[WARM_N];   // nearby lights (xyz, falloff m): a streak near a lantern or lit window catches its light
varying float vSide, vAlpha, vEnd, vWarm, vW;
#include <fog_pars_vertex>
void main() {
  vAlpha = iTail.w;
  vec4 a = projectionMatrix * viewMatrix * vec4(iHead, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(iHead + iTail.xyz, 1.0);
  if (vAlpha <= 0.0 || a.w < 0.2 || b.w < 0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vSide = 0.0; vEnd = 0.0; vWarm = 0.0; vW = 1.0; return; }
  // width and alpha by depth: near drops are wide, out of focus and faint; far ones hairlines that fade into haze
  float dn = clamp((a.w - 1.2) / 4.0, 0.0, 1.0), df = smoothstep(6.0, 22.0, a.w);
  float wcss = mix(mix(2.6, 1.05, dn), 0.6, df);
  vW = wcss * uDpr;
  vAlpha *= mix(mix(0.55, 1.0, dn), 0.5, df);
  vec2 half_ = uResolution * 0.5;
  vec2 sa = a.xy / a.w * half_, sb = b.xy / b.w * half_;
  vec2 dir = sb - sa; float len = length(dir);
  dir = len > 1e-3 ? dir / len : vec2(0.0, 1.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float hw = max(vW, 1.0) * 0.5 + 1.0;            // one extra pixel each side for the anti-aliased edge
  bool head = aCorner.y < 0.5;
  vec4 p = head ? a : b;
  vec2 s = (head ? sa : sb) + nrm * aCorner.x * hw + dir * (head ? -0.5 : 0.5);
  gl_Position = vec4(s / half_ * p.w, p.z, p.w);
  vSide = aCorner.x * hw;
  vEnd = aCorner.y;
  vAlpha *= clamp(len / 3.0, 0.25, 1.0) * min(vW, 1.0);   // sub-pixel streaks: fainter, not thicker
  // wl: the drop is near a light (it catches it: warmer, a little more opaque); bg: the drop is well in front of a lit
  // area on screen (a lit facade behind it), where a pale streak only veils the facade, so it fades there
  float wl = 0.0, bg = 0.0;
  for (int k = 0; k < WARM_N; k++) {
    vec4 L = uWarm[k];
    if (L.w <= 0.0) continue;
    wl += exp(-distance(iHead, L.xyz) / L.w);
    vec4 lp = projectionMatrix * viewMatrix * vec4(L.xyz, 1.0);
    if (lp.w > a.w + 2.0) {
      vec2 dl = sa - lp.xy / lp.w * half_;
      float rpx = 1.6 * L.w * projectionMatrix[1][1] * half_.y / lp.w;
      bg += exp(-dot(dl, dl) / (rpx * rpx));
    }
  }
  // round 5: a drop between the camera and a light is backlit: it turns warm (bg feeds the tint) and keeps more of its
  // alpha near the light (wl), so the rain reads as warm dashes over the lanterns and in the shafts, pale elsewhere
  vWarm = min(wl + 0.5 * min(bg, 1.0), 1.6);
  vAlpha *= (1.0 + 0.5 * min(wl, 1.0)) * (1.0 - 0.45 * min(bg, 1.0));
  vec4 mvPosition = viewMatrix * vec4(iHead, 1.0);
  #include <fog_vertex>
}`;
const STREAK_FRAG = /* glsl */`
uniform float uFlash;
uniform vec3 uColor, uWarmColor;
varying float vSide, vAlpha, vEnd, vWarm, vW;
#include <fog_pars_fragment>
void main() {
  float wd = max(vW, 1.0);
  float edge = vW > 2.2 ? exp(-vSide * vSide / (0.18 * wd * wd)) : clamp(wd * 0.5 + 0.5 - abs(vSide), 0.0, 1.0);
  float taper = mix(1.0, 0.15, vEnd);
  float a = min(vAlpha * edge * taper, 0.95);
  if (a < 0.003) discard;
  vec3 c = uColor * (1.0 + uFlash * 4.0) + uWarmColor * vWarm;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const SPLASH_VERT = /* glsl */`
attribute vec2 aCorner;      // x -1..1, y 0..1
attribute vec4 iSplash;      // x, y, z, start time
attribute float iSize;
uniform float uTime, uLife;
varying vec2 vUv;
varying float vAge;
#include <fog_pars_vertex>
void main() {
  vAge = (uTime - iSplash.w) / uLife;
  if (vAge < 0.0 || vAge > 1.0 || iSize <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUv = vec2(0.0); return; }
  // upright billboard: faces the camera around the vertical axis
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 right = normalize(vec3(camRight.x, 0.0, camRight.z) + 1e-5);
  vec3 w = iSplash.xyz + right * aCorner.x * iSize + vec3(0.0, aCorner.y * iSize * 0.8, 0.0);
  vUv = aCorner;
  vec4 mvPosition = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const SPLASH_FRAG = /* glsl */`
uniform vec3 uColor, uWarmColor;
uniform float uFlash;
varying vec2 vUv;
varying float vAge;
#include <fog_pars_fragment>
void main() {
  float a = 0.0;
  // crown droplets thrown up and out on parabolas
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float side = (fi / 5.0) * 2.0 - 1.0;
    vec2 c = vec2(side * (0.25 + 0.65 * vAge), 0.05 + (1.8 - 0.4 * abs(side)) * vAge * (1.0 - vAge));
    vec2 d = (vUv - c) * vec2(1.0, 1.4);
    a += smoothstep(0.075, 0.03, length(d));
  }
  // flattened ring on the ground
  float rr = 0.2 + 0.75 * vAge;
  float ring = smoothstep(0.08, 0.0, abs(abs(vUv.x) - rr)) * smoothstep(0.1, 0.0, vUv.y);
  a = (a * 0.9 + ring * 0.6) * (1.0 - vAge) * (1.0 - vAge);
  if (a < 0.004) discard;
  vec3 c = uColor * (1.4 + uFlash * 4.0) + uWarmColor * 0.4;
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Far rain: one full-screen quad placed at FAR_D in depth, so anything nearer (the town) hides it and it shows over the
// sky and the far bank. Streaks are drawn in view-direction angles (azimuth, tan elevation), so they stay put in the
// world when the camera turns; two layers of thin faint lines, width from fwidth (~1 px), warmer low down (town light).
const FAR_VERT = /* glsl */`
uniform float uDepthNdc;
varying vec2 vNdc;
void main() { vNdc = position.xy; gl_Position = vec4(position.xy, uDepthNdc, 1.0); }`;
const FAR_FRAG = /* glsl */`
uniform mat4 uInvProj, uCamWorld;
uniform float uTime, uAlpha, uFlash;
uniform vec3 uColor, uWarmColor;
varying vec2 vNdc;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float layer(vec2 a, float cols, float rows, float speed, float slant, float seed) {
  vec2 q = vec2(a.x * cols + a.y * rows * slant, a.y * rows + uTime * speed);
  float c = floor(q.x);
  float ph = h1(c + seed), on = step(0.55, h1(c * 1.7 + seed + 3.0));
  float seg = fract(q.y * 0.25 + ph * 7.0);                    // one dash every 4 rows, at a random phase per column
  float dash = smoothstep(0.0, 0.03, seg) * (1.0 - smoothstep(0.08, 0.2, seg));
  float fx = abs(fract(q.x) - 0.5);
  float line = clamp(1.0 - fx / max(fwidth(q.x), 1e-4), 0.0, 1.0);
  return on * dash * line;
}
void main() {
  vec4 vp = uInvProj * vec4(vNdc, 1.0, 1.0);
  vec3 r = normalize((uCamWorld * vec4(normalize(vp.xyz / vp.w), 0.0)).xyz);
  vec2 a = vec2(atan(r.x, -r.z), r.y / max(length(r.xz), 1e-3));
  float s = layer(a, 210.0, 34.0, 9.0, 0.11, 0.0) * 0.7 + layer(a, 380.0, 60.0, 13.0, 0.11, 17.0) * 0.45;
  float warm = 1.0 - smoothstep(-0.05, 0.35, a.y);
  float al = s * uAlpha * (1.0 - smoothstep(0.6, 1.4, a.y));
  if (al < 0.003) discard;
  vec3 c = uColor * (1.0 + uFlash * 4.0) + uWarmColor * warm;
  gl_FragColor = vec4(c, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const HEIGHT_VERT = /* glsl */`
varying float vY;
void main() {
  vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  vec4 w = modelMatrix * p;
  vY = w.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const HEIGHT_FRAG = /* glsl */`
varying float vY;
void main() {
  float v = clamp((vY + 2.0) / 24.0, 0.0, 1.0) * 255.0;
  gl_FragColor = vec4(floor(v) / 255.0, fract(v), 0.0, 1.0);
}`;

export async function create(ctx) {
  const { THREE, renderer, scene, camera } = ctx;
  const q = ctx.q || 'med';
  const params = ctx.params || new URLSearchParams(location.search);
  const L = ctx.layout || {};
  const waterY = Number.isFinite(L.waterY) ? L.waterY : -1.1;
  const quayZ = Number.isFinite(L.quayEdge) ? L.quayEdge : 0;
  const rand = mulberry32(((ctx.seed ?? 11) * 104729 + 7) >>> 0);   // own stream: creation order does not matter
  const lin = (hex) => new THREE.Color(hex);

  // ---------------------------------------------------------------- top-down height field of the town (roofs)
  // One orthographic render of what is already in the scene, read back once: drops stop on roofs and splash there.
  const HF = { x0: -24, x1: 20, z0: -20, z1: 1, w: 176, h: 84, data: null };
  try {
    const rt = new THREE.WebGLRenderTarget(HF.w, HF.h, { depthBuffer: true });
    const cam = new THREE.OrthographicCamera(HF.x0, HF.x1, -HF.z0, -HF.z1, 0.1, 80);
    // looking straight down: screen x = world x, screen up = world -z
    cam.position.set(0, 50, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
    cam.left = HF.x0; cam.right = HF.x1; cam.top = -HF.z0; cam.bottom = -HF.z1;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const hm = new THREE.ShaderMaterial({ vertexShader: HEIGHT_VERT, fragmentShader: HEIGHT_FRAG, side: THREE.DoubleSide });
    const prev = { bg: scene.background, fog: scene.fog, ov: scene.overrideMaterial, rt: renderer.getRenderTarget(), auto: renderer.shadowMap.autoUpdate };
    const hidden = [];
    scene.traverse((o) => { if (o.visible && o.userData && (o.userData.fx || o.userData.noHeight)) { hidden.push(o); o.visible = false; } });
    scene.background = null; scene.fog = null; scene.overrideMaterial = hm; renderer.shadowMap.autoUpdate = false;
    const cc = new THREE.Color(); renderer.getClearColor(cc); const ca = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
    const px = new Uint8Array(HF.w * HF.h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, HF.w, HF.h, px);
    renderer.setRenderTarget(prev.rt); renderer.setClearColor(cc, ca);
    scene.background = prev.bg; scene.fog = prev.fog; scene.overrideMaterial = prev.ov; renderer.shadowMap.autoUpdate = prev.auto;
    hidden.forEach((o) => { o.visible = true; });
    const data = new Float32Array(HF.w * HF.h);
    let hits = 0;
    for (let i = 0; i < HF.w * HF.h; i++) {
      if (px[i * 4 + 3] < 128) { data[i] = -99; continue; }
      data[i] = (px[i * 4] + px[i * 4 + 1] / 255) / 255 * 24 - 2; hits++;
    }
    HF.data = data; HF.hits = hits;
    rt.dispose(); hm.dispose();
  } catch (err) { HF.data = null; HF.error = String(err && err.message || err); }

  // ground under a point: roof / object from the height field, else quay (y 0) or water
  function groundAt(x, z) {
    let base = z > quayZ ? waterY : 0;
    if (HF.data && x > HF.x0 && x < HF.x1 && z > HF.z0 && z < HF.z1) {
      const ix = Math.floor((x - HF.x0) / (HF.x1 - HF.x0) * HF.w);
      const iz = Math.floor((z - HF.z0) / (HF.z1 - HF.z0) * HF.h);   // row 0 = bottom of the image = z1 side
      const v = HF.data[(HF.h - 1 - iz) * HF.w + ix];
      if (v > base) base = v;
    }
    return base;
  }

  // ---------------------------------------------------------------- streak pool
  // round 4: between round 2 (too faint) and round 3 (a near-white curtain over the facades), ~-35 % from round 3
  const nRain = q === 'low' ? 1350 : q === 'high' ? 2900 : 1950;
  const eaves = Array.isArray(L.eaves) ? L.eaves.filter((v) => v && Number.isFinite(v.x)) : [];
  const nDrip = eaves.length ? (q === 'low' ? 24 : 40) : 0;
  const N = nRain + nDrip;
  const pos = new Float32Array(N * 3), spd = new Float32Array(N), rank = new Float32Array(N);
  const fade = new Float32Array(N), wait = new Float32Array(N);
  for (let i = 0; i < N; i++) { rank[i] = rand(); spd[i] = REF_SPEED * (0.85 + 0.3 * rand()); }

  const sgeo = new THREE.InstancedBufferGeometry();
  sgeo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
  sgeo.setIndex([0, 1, 2, 0, 2, 3]);
  const headAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); headAttr.setUsage(THREE.DynamicDrawUsage);
  const tailAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); tailAttr.setUsage(THREE.DynamicDrawUsage);
  sgeo.setAttribute('iHead', headAttr); sgeo.setAttribute('iTail', tailAttr);
  sgeo.instanceCount = N;
  const warmPos = new THREE.Vector3(-0.5, 1.8, -3.2);
  if (L.lanternShop && L.lanternShop.front && L.lanternShop.front.getCenter) {
    L.lanternShop.front.getCenter(warmPos); warmPos.z += 1.0;
  }
  // nearby lights the streaks catch: the shop front, up to 3 lit windows, up to 8 hanging lanterns spread along x
  const WARM_N = 12;
  const warmU = Array.from({ length: WARM_N }, () => new THREE.Vector4(0, -999, 0, 0));
  let nw = 0;
  warmU[nw++].set(warmPos.x, warmPos.y, warmPos.z, 4.0);
  if (Array.isArray(L.windows)) for (const b of L.windows.slice(0, 3)) {
    if (!b || !b.isBox3 || nw >= WARM_N) continue;
    const c = b.getCenter(new THREE.Vector3()); warmU[nw++].set(c.x, c.y, b.max.z + 0.8, 2.2);
  }
  const lps = Array.isArray(L.lanterns) ? L.lanterns.filter((l) => l && l.pivot && Number.isFinite(l.pivot.x)).sort((a, b) => a.pivot.x - b.pivot.x) : [];
  const nl = Math.min(WARM_N - nw, 8, lps.length);
  for (let k = 0; k < nl; k++) {
    const l = lps[Math.floor((k + 0.5) / nl * lps.length)];
    warmU[nw++].set(l.pivot.x, l.pivot.y - (l.length || 0.5) * 0.6, l.pivot.z, 1.5);
  }
  const smat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uResolution: { value: new THREE.Vector2(1, 1) }, uDpr: { value: 1 }, uFlash: { value: 0 },
      uColor: { value: lin(0x8a9cb6).multiplyScalar(0.42) }, uWarmColor: { value: lin(0xffb55a).multiplyScalar(0.8) },
      uWarm: { value: warmU },
    }]),
    defines: { WARM_N },
    vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, fog: true,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  smat.uniforms.uWarm.value = warmU;
  if (ctx.registerResolution) ctx.registerResolution(smat.uniforms.uResolution, 'rain.uResolution');
  const streaks = new THREE.Mesh(sgeo, smat);
  streaks.name = 'fx.rain'; streaks.userData.fx = true; streaks.userData.noReflect = true;
  streaks.frustumCulled = false; streaks.renderOrder = 8;
  scene.add(streaks);

  // ---------------------------------------------------------------- splash pool
  const nSplash = q === 'low' ? 180 : q === 'high' ? 400 : 280;
  const pgeo = new THREE.InstancedBufferGeometry();
  pgeo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
  pgeo.setIndex([0, 1, 2, 0, 2, 3]);
  const spAttr = new THREE.InstancedBufferAttribute(new Float32Array(nSplash * 4).fill(-100), 4); spAttr.setUsage(THREE.DynamicDrawUsage);
  const szAttr = new THREE.InstancedBufferAttribute(new Float32Array(nSplash), 1); szAttr.setUsage(THREE.DynamicDrawUsage);
  pgeo.setAttribute('iSplash', spAttr); pgeo.setAttribute('iSize', szAttr);
  pgeo.instanceCount = nSplash;
  const pmat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uLife: { value: 0.4 }, uFlash: { value: 0 },
      uColor: { value: lin(0x9fb2c8).multiplyScalar(0.8) }, uWarmColor: { value: lin(0xffb55a).multiplyScalar(0.55) },
    }]),
    vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, fog: true,
    transparent: true, depthWrite: false,
  });
  const splashes = new THREE.Mesh(pgeo, pmat);
  splashes.name = 'fx.splashes'; splashes.userData.fx = true; splashes.userData.noReflect = true;
  splashes.frustumCulled = false; splashes.renderOrder = 7;
  scene.add(splashes);
  // ---------------------------------------------------------------- far rain layer
  const FAR_D = 30;
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  fgeo.setIndex([0, 1, 2, 0, 2, 3]);
  const fmat = new THREE.ShaderMaterial({
    uniforms: {
      uDepthNdc: { value: 0.99 }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
      uTime: { value: 0 }, uAlpha: { value: 0.22 }, uFlash: { value: 0 },
      uColor: { value: lin(0x8fb0b4).multiplyScalar(0.45) }, uWarmColor: { value: lin(0xffb070).multiplyScalar(0.25) },
    },
    vertexShader: FAR_VERT, fragmentShader: FAR_FRAG,
    transparent: true, depthWrite: false, depthTest: true,
  });
  const farRain = new THREE.Mesh(fgeo, fmat);
  farRain.name = 'fx.farRain'; farRain.userData.fx = true; farRain.userData.noReflect = true;
  farRain.frustumCulled = false; farRain.renderOrder = 4;
  scene.add(farRain);
  const farTmp = new THREE.Vector4();
  let farClock = 0;

  let splashIdx = 0, splashCount = 0, splashClock = 0;
  // a crown never smaller than ~4 px on screen (0.0055 x distance at the quay view's fov), or it vanishes at 20 m
  const splashSize = (x, z, base) => Math.max(base, 0.0055 * Math.hypot(x - camPos.x, z - camPos.z));
  function splash(x, y, z, size) {
    const k = splashIdx * 4;
    spAttr.array[k] = x; spAttr.array[k + 1] = y + 0.005; spAttr.array[k + 2] = z; spAttr.array[k + 3] = splashClock;
    szAttr.array[splashIdx] = size;
    splashIdx = (splashIdx + 1) % nSplash; splashCount++;
    spAttr.needsUpdate = true; szAttr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- spawning in the view cone
  const v3 = new THREE.Vector3(), fwd = new THREE.Vector3(), camPos = new THREE.Vector3(), dir = new THREE.Vector3();
  const NEAR = 1.2, FAR = q === 'low' ? 22 : 28;
  // depth with density ∝ d² so the screen fill is even (animation-video.md §7)
  // plus a few drops close to the lens (5 %): wide, soft and faint, they give the rain its depth
  const depthSample = () => rand() < 0.05 ? NEAR + rand() * 3.5 : Math.cbrt(NEAR ** 3 + rand() * (FAR ** 3 - NEAR ** 3));
  function pointInView(ndcX, ndcY, d, out) {
    v3.set(ndcX, ndcY, 0.5).unproject(camera);
    dir.subVectors(v3, camPos).normalize();
    const along = dir.dot(fwd);
    return out.copy(dir).multiplyScalar(d / Math.max(along, 0.05)).add(camPos);
  }
  function spawn(i, top) {
    const d = depthSample();
    const ndcY = top ? 0.97 + rand() * 0.06 : rand() * 2 - 1;
    pointInView(rand() * 2 - 1, ndcY, d, v3);
    pos[i * 3] = v3.x; pos[i * 3 + 1] = v3.y; pos[i * 3 + 2] = v3.z;
    fade[i] = top ? 1 : 0;              // a drop born mid-view fades in instead of popping
  }
  function spawnDrip(i) {
    const k = Math.floor(rand() * eaves.length);
    const a = eaves[k], b = eaves[Math.min(eaves.length - 1, k + 1)];
    const f = (b && a.distanceTo(b) < 8) ? rand() : 0;
    pos[i * 3] = a.x + (b.x - a.x) * f; pos[i * 3 + 1] = a.y + (b.y - a.y) * f - 0.02; pos[i * 3 + 2] = a.z + (b.z - a.z) * f;
    spd[i] = 0; fade[i] = 1;
    wait[i] = 0.2 + rand() * 2.6;
  }

  camera.updateMatrixWorld();
  camPos.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(fwd);
  for (let i = 0; i < nRain; i++) { spawn(i, false); fade[i] = 1; }
  for (let i = nRain; i < N; i++) { spawnDrip(i); wait[i] = rand() * 3; }

  // ---------------------------------------------------------------- state
  let target = params.get('rain') === '0' ? 0 : 1, intensity = target;
  let advance = 0, speedScale = 1, inView = 1, splashAcc = 0, landings = 0;
  const onToggle = (d) => { if (d && d.key === 'rain') target = d.value ? 1 : 0; };
  if (ctx.events && ctx.events.on) ctx.events.on('toggle', onToggle);
  const wind = new THREE.Vector2(0.9, 0.35);
  const groundSplashRate = q === 'low' ? 240 : q === 'high' ? 520 : 360;    // extra crowns per second on the quay
  if (ctx.fx === undefined) { try { ctx.fx = {}; } catch (e) { /* frozen ctx */ } }

  function update(dt, t) {
    const reduced = !!ctx.reduced;
    speedScale = reduced ? 0.25 : 1;
    const sdt = dt * speedScale;
    intensity += (target - intensity) * (1 - Math.pow(0.25, dt));
    if (Math.abs(target - intensity) < 1e-3) intensity = target;
    if (ctx.fx) ctx.fx.rain = intensity;
    advance += REF_SPEED * sdt;
    splashClock += sdt;
    const flash = (ctx.fx && Number.isFinite(ctx.fx.flash)) ? ctx.fx.flash : 0;
    smat.uniforms.uFlash.value = flash; pmat.uniforms.uFlash.value = flash;
    pmat.uniforms.uTime.value = splashClock;
    smat.uniforms.uDpr.value = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    if (!ctx.registerResolution) renderer.getDrawingBufferSize(smat.uniforms.uResolution.value);

    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(fwd);
    const gust = 1 + 0.35 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 1.13);
    const wx = wind.x * gust, wz = wind.y * gust;
    const streakTime = 0.035 * (reduced ? 0.5 : 1);    // seconds of motion a streak shows (its length)
    const H = headAttr.array, T = tailAttr.array;
    let alive = 0, visible = 0;
    for (let i = 0; i < N; i++) {
      const drip = i >= nRain;
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      let vy;
      if (drip) {
        if (wait[i] > 0) { wait[i] -= sdt; T[i * 4 + 3] = 0; continue; }
        spd[i] = Math.min(7.5, spd[i] + 9.8 * sdt);
        vy = spd[i];
        y -= vy * sdt;
      } else {
        vy = spd[i];
        x += wx * sdt; y -= vy * sdt; z += wz * sdt;
      }
      const g = groundAt(x, z);
      let respawn = 0;
      if (y <= g) {
        landings++;
        const onWater = g <= waterY + 0.01;
        const dist = Math.hypot(x - camPos.x, z - camPos.z);
        if (drip || rank[i] < intensity) {
          if (!onWater && dist < 30) splash(x, g, z, splashSize(x, z, drip ? 0.09 : 0.06 + 0.03 * rand()));
          else if (onWater && dist < 12 && rand() < 0.5) splash(x, g, z, 0.035 + 0.02 * rand());   // small jumps on the river
        }
        respawn = 1;
      }
      // leave the view cone ⇒ come back inside it (above the top edge when it fell out of the bottom)
      v3.set(x, y, z).project(camera);
      const depth = (x - camPos.x) * fwd.x + (y - camPos.y) * fwd.y + (z - camPos.z) * fwd.z;
      const inside = depth > NEAR * 0.8 && depth < FAR * 1.1 && Math.abs(v3.x) <= 1.0 && Math.abs(v3.y) <= 1.0;
      if (!drip && !respawn) {
        if (depth < NEAR * 0.5 || depth > FAR * 1.15 || Math.abs(v3.x) > 1.03) respawn = 2;
        else if (v3.y < -1.0) respawn = 1;
        else if (v3.y > 1.6) respawn = 2;
      }
      if (respawn) {
        if (drip) { spawnDrip(i); T[i * 4 + 3] = 0; continue; }
        spawn(i, respawn === 1);
        x = pos[i * 3]; y = pos[i * 3 + 1]; z = pos[i * 3 + 2];
      } else { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; }
      fade[i] = Math.min(1, fade[i] + dt * 6);
      const on = drip ? intensity : (rank[i] < intensity ? 1 : 0);
      if (!drip) { alive++; if (inside && !respawn) visible++; }
      H[i * 3] = x; H[i * 3 + 1] = y; H[i * 3 + 2] = z;
      // tail points back along the velocity: up and against the wind
      const len = streakTime;
      T[i * 4] = drip ? 0 : -wx * len; T[i * 4 + 1] = vy * len + (drip ? 0.02 : 0); T[i * 4 + 2] = drip ? 0 : -wz * len;
      T[i * 4 + 3] = on * fade[i] * (drip ? 0.85 : 0.64 + 0.36 * rank[i]);   // round 5: +22 % alpha (count unchanged)
    }
    inView = alive ? visible / alive : 1;
    headAttr.needsUpdate = true; tailAttr.needsUpdate = true;

    // extra crowns on the quay and pavement (most real drops are too fast to see as streaks)
    splashAcc += groundSplashRate * intensity * sdt;
    let guard = 0;
    while (splashAcc >= 1 && guard++ < 64) {
      splashAcc -= 1;
      pointInView(rand() * 2 - 1, -1 + rand() * 1.3, 1, v3);
      dir.subVectors(v3, camPos).normalize();
      if (dir.y > -0.02) continue;
      let s = (0 - camPos.y) / dir.y;
      let hx = camPos.x + dir.x * s, hz = camPos.z + dir.z * s;
      if (hz > quayZ - 0.05) {                          // over the river: a small jump near the camera only
        s = (waterY - camPos.y) / dir.y; hx = camPos.x + dir.x * s; hz = camPos.z + dir.z * s;
        if (s < 12 && hz > quayZ + 0.1) splash(hx, waterY, hz, 0.035 + 0.02 * rand());
        continue;
      }
      if (s > 30) continue;
      const gy = groundAt(hx, hz);
      if (gy > 0.05) continue;                         // a roof or object is in front: the streak landings cover roofs
      splash(hx, 0, hz, splashSize(hx, hz, 0.05 + 0.03 * rand()));
    }
    streaks.visible = intensity > 0.002;
    // far layer: depth of FAR_D in this camera's NDC, camera matrices for the view ray
    farClock += sdt;
    farTmp.set(0, 0, -FAR_D, 1).applyMatrix4(camera.projectionMatrix);
    fmat.uniforms.uDepthNdc.value = Math.min(0.9999, farTmp.z / farTmp.w);
    fmat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    fmat.uniforms.uCamWorld.value.copy(camera.matrixWorld);
    fmat.uniforms.uTime.value = farClock; fmat.uniforms.uFlash.value = flash;
    fmat.uniforms.uAlpha.value = 0.22 * intensity;
    farRain.visible = intensity > 0.002;
  }

  // On-screen streak length of near drops (depth < 6 m) over far ones (depth > 14 m), in buffer pixels.
  function depthRatio() {
    camera.updateMatrixWorld(); camPos.setFromMatrixPosition(camera.matrixWorld); camera.getWorldDirection(fwd);
    const res = new THREE.Vector2(); renderer.getDrawingBufferSize(res);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), H = headAttr.array, T = tailAttr.array;
    let ns = 0, nn = 0, fs = 0, fn = 0;
    for (let i = 0; i < nRain; i++) {
      if (T[i * 4 + 3] <= 0) continue;
      a.set(H[i * 3], H[i * 3 + 1], H[i * 3 + 2]);
      const dep = (a.x - camPos.x) * fwd.x + (a.y - camPos.y) * fwd.y + (a.z - camPos.z) * fwd.z;
      b.set(a.x + T[i * 4], a.y + T[i * 4 + 1], a.z + T[i * 4 + 2]);
      a.project(camera); b.project(camera);
      if (Math.abs(a.x) > 1 || Math.abs(a.y) > 1) continue;
      const len = Math.hypot((a.x - b.x) * res.x * 0.5, (a.y - b.y) * res.y * 0.5);
      if (dep < 6) { ns += len; nn++; } else if (dep > 14) { fs += len; fn++; }
    }
    lastDepth = { near: nn, far: fn, nearPx: nn ? +(ns / nn).toFixed(1) : null, farPx: fn ? +(fs / fn).toFixed(1) : null };
    return nn && fn ? +((ns / nn) / (fs / fn)).toFixed(2) : null;
  }
  let lastDepth = null;

  return {
    update,
    check() {
      return {
        rainDepthRatio: depthRatio(),
        rainInViewFraction: +inView.toFixed(3),
        rainSpeedScale: speedScale,
        rainDropAdvance: +advance.toFixed(4),
        rainIntensity: +intensity.toFixed(3),
        rainDepth: lastDepth, rainDrops: nRain, rainWarmLights: nw, farRainLayer: farRain.visible, rainDrips: nDrip, splashes: splashCount,
        heightField: HF.data ? { hits: HF.hits, cells: HF.w * HF.h } : { error: HF.error || 'none' },
      };
    },
    dispose() {
      if (ctx.events && ctx.events.off) ctx.events.off('toggle', onToggle);
      scene.remove(streaks, splashes, farRain);
      sgeo.dispose(); smat.dispose(); pgeo.dispose(); pmat.dispose(); fgeo.dispose(); fmat.dispose();
    },
    onContextRestored() { headAttr.needsUpdate = true; tailAttr.needsUpdate = true; spAttr.needsUpdate = true; szAttr.needsUpdate = true; },
  };
}
