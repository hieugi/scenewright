// Creekside Forge: overcast dusk sky dome, rain haze (fog) and the env map for reflections (owner B5).
// One sky model (look/skymodel.js) drives the dome, the hemisphere light (lights.js), the env and the fog colour, so they
// stay in tone (sky-sun.md §3, §5). The dome is a hand-tuned gradient scaled so its horizontal illuminance equals the
// preset's lux; a slow, low-contrast cloud deck drifts over it; the sun is only a broad warm glow behind cloud.
// Fog: FogExp2 coloured by the horizon (scene units, linear HDR), denser in rain. Env: PMREM of the same dome + dark ground,
// rebuilt sparsely when dusk/rain moved (reflections only; diffuse sky is the hemisphere light, see look/skyvis.js).
// The sky never gets brighter than the forge core: invariant skyBelowForgeCore, measured on pixels in post.js.
import { skyState, SUN_DIR, lum } from './look/skymodel.js';

const DOME_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.99999;      // at the far end of the depth range: never in front of anything
}`;
const DOME_FS = /* glsl */ `
uniform vec3 uHor, uZen, uGlow, uGround, uSun;
uniform float uTime, uRain, uClouds, uHaze, uForest;
varying vec3 vDir;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // hue from the palette, luminance CIE overcast (1 + 2h)/3 + rain-haze in-scatter rising toward the horizon
  // (look/skymodel.js skyProfile; r3: band 0.1 wide and additive, was a 0.07 sliver hidden by the tree line: flat sky card)
  float hh = max(h, 0.0);
  vec3 c = mix(uHor, uZen, smoothstep(-0.02, 0.6, h)) * ((1.0 + 2.0 * hh) / 3.0 + uHaze * exp(-hh / 0.1));
  float m = max(dot(d, uSun), 0.0);
  // r3: in the env map (reflections) the warm glow low on the horizon is behind the forest around the clearing: wet ground
  // reflected it as an orange smear beside the shed even with the forge out (both critics: "warm light leaks")
  c += uGlow * (0.35 * m * m * m + 0.4 * pow(m, 16.0)) * mix(1.0, smoothstep(0.12, 0.32, h), uForest);
  if (h > -0.02 && uClouds > 0.0) {
    // cloud deck seen from below: project onto a plane, drift with the wind; darker bellies, brighter thin parts
    vec2 q = d.xz / (max(h, 0.0) + 0.12) * 0.9 + vec2(uTime * 0.012, uTime * 0.004);
    float n = fbm(q) * 0.65 + fbm(q * 3.1 + 5.0) * 0.35;
    float k = mix(0.72, 1.12, n);
    k = mix(1.0, k, uClouds * smoothstep(-0.02, 0.12, h) * (1.0 - 0.5 * uRain));
    c *= k;
  }
  // below the horizon: haze over the dark forest floor
  c = mix(c, uGround, smoothstep(0.0, -0.12, h) * 0.85);
  gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
}`;

export function create(ctx) {
  const { THREE, scene, renderer } = ctx;
  const L = ctx.modules.lights;
  const gray = ctx.diag === 'gray';
  const U = {
    uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(...SUN_DIR) },
    uTime: { value: 0 }, uRain: { value: 1 }, uClouds: { value: 1 }, uHaze: { value: 0 }, uForest: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide,
    depthWrite: false, fog: false, toneMapped: false });
  mat.userData.keepInClay = true;                       // the sky is light, it stays in clay
  ctx.materials.register('skyDome', mat, ['sky']);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), mat);
  dome.name = 'skyDome'; dome.frustumCulled = false; dome.renderOrder = -1000;
  dome.userData.followsCamera = true; dome.userData.noShadow = true;
  dome.castShadow = false; dome.receiveShadow = false;
  scene.add(dome);

  const fog = new THREE.FogExp2(0x000000, 0.01);
  scene.fog = fog;

  // ---- env map: PMREM of the same dome (no clouds, they would only add noise to blurred reflections) -----------------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envU = THREE.UniformsUtils.clone(U); envU.uClouds.value = 0; envU.uForest.value = 1;
  const envMat = new THREE.ShaderMaterial({ uniforms: envU, vertexShader: DOME_VS.replace('gl_Position.z = gl_Position.w * 0.99999;', ''),
    fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat));
  let envRT = null, envKey = '';
  function buildEnv(force = false) {
    const key = `${ctx.env.dusk.toFixed(2)}|${ctx.env.rain.toFixed(1)}`;
    if (!force && key === envKey) return;
    envKey = key;
    for (const k of ['uHor', 'uZen', 'uGlow', 'uGround']) envU[k].value.copy(U[k].value);
    envU.uHaze.value = U.uHaze.value;
    const rt = pmrem.fromScene(envScene, 0.02, 0.1, 100);
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt;
    builds++;
  }
  let builds = 0, sinceBuild = 0;

  // r3: aerial perspective (light critic: trees 40 m back as contrasty as the midground). FogExp2 keeps near contrast (Gaussian
  // in distance): in rain 0.02 → 10 m 4 %, 20 m 15 %, 40 m 47 %, 60 m 76 % of the horizon colour; r2 (0.013) gave 40 m 24 %.
  // 0.027 (tried) greyed the whole dusk: Neutral's quadratic toe multiplies any haze added to the dark ground (0.02 → 0.033
  // exposed is 2.7× on screen), so the near field must stay almost clear. r1's wash: a fog colour far above the sky band.
  const fogDensity = (rain) => 0.007 + 0.013 * rain;
  const toGray = (c) => (gray ? c.setScalar(c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722) : c);
  function apply() {
    U.uHor.value.copy(L.sky.horC); U.uZen.value.copy(L.sky.zenC); U.uGlow.value.copy(L.sky.glow);
    U.uHaze.value = L.sky.hazeBand;
    U.uGround.value.copy(L.sky.ground).lerp(L.sky.horizon, 0.35);       // haze over the ground below the horizon
    U.uRain.value = ctx.env.rain;
    if (gray) { for (const k of ['uHor', 'uZen', 'uGlow', 'uGround']) toGray(U[k].value); U.uClouds.value = 0; }
    // r2: fog = the horizon radiance itself (in-scatter under overcast ≈ the horizon), so far trees fade INTO the sky band;
    // r1 used 0.8 × a horizon 2.8× brighter than the zenith: a pale mid-grey wash over the whole frame
    fog.color.copy(L.sky.horizon);
    if (gray) toGray(fog.color);
    fog.density = fogDensity(ctx.env.rain);
    L.fog.color.copy(fog.color); L.fog.density = fog.density;
  }
  apply();
  buildEnv(true);
  ctx.registerWarmup(() => { L.update?.(); apply(); buildEnv(true); });

  return {
    dome, fog,
    update(dt, t) {
      apply();
      U.uTime.value = t;
      dome.position.copy(ctx.camera.position);
      sinceBuild += dt;
      if (sinceBuild > 0.5 || !ctx.env.settled) { if (sinceBuild > 0.25) { buildEnv(false); sinceBuild = 0; } }
    },
    check() {
      // r2: the invariant skyBelowForgeCore is measured on rendered pixels in post.js (sky pixels vs forge core pixels);
      // the model's numbers stay here as info (r1 compared model nits only and passed while the picture said otherwise)
      const s = L.state;
      const coreNits = ctx.modules.forge?.coreNits ?? null;
      return {
        invariants: [],
        info: { skyMaxNits: +s.maxSkyL.toFixed(2), horizonNits: +lum(s.horizon).toFixed(2), zenithNits: +lum(s.zenith).toFixed(2),
          modelSkyToCore: coreNits ? +(s.maxSkyL / coreNits).toFixed(4) : null, fogDensity: +fog.density.toFixed(4), envBuilds: builds },
      };
    },
    dispose() { scene.remove(dome); envRT?.dispose(); pmrem.dispose(); },
  };
}
