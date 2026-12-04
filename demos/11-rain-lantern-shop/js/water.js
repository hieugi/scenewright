// water.js — the river: analytic rain rings and click ripples, a half-resolution half-float planar reflection with a
// vertical streak blur, Fresnel, capillary detail that fades with distance, and floating paper flower lanterns.
// Recipe: scenewright-procedural recipes/ripple-water-reflection.md; lighting-post.md §12 (gated mirror, oblique clip plane).

const REFLECTION_SCALE = 0.5;
const MAX_CLICKS = 6;
const MAX_LANTERNS = 16;
const MAX_BOATS = 8;     // round 9: hull footprints cut out of the water (no water inside a floating boat)
const RING_ON = 0.95, RING_LIFE = 0.8;   // share of cells with a drop at full rain; ring life (s), as in the shader
const RING_FADE_A = 0.10, RING_FADE_B = 0.22;  // pixel footprint (m) where rings fade out (sub-pixel beyond)
const RING_SLOPE = 0.18;                       // peak slope of a ring crest: low contrast, it shows only in reflections
// round 4: back to round 2's long columns (~3-4x the source's height, soft tail); round 3's 0.028 read as dim smudges
const STREAK_HALF_UV = 0.07;                   // half length of a light's reflected streak, in screen uv (before roughness)
// Reflection gain never above 1 (a reflection is never brighter than its source): the mirrored image rises fast with
// Fresnel to REFL_CAP (round 4: 0.78, round 3 0.6 left the river dim) and the modest highlight floor that keeps near
// streaks readable adds at most HL_CAP on top, so REFL_CAP + HL_CAP <= 1.
const REFL_BOOST = 2.8, REFL_CAP = 0.78, HL_GAIN = 5.0, HL_CAP = 0.22, HL_FLOOR = 0.06;
const RING_LIT = 0.7;                          // cool sky glint on ring crests near the camera (fades by fw 0.07 m)

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERT = /* glsl */`
uniform mat4 uTexMat;
varying vec3 vWorld;
varying vec4 vRefl;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vRefl = uTexMat * w;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
uniform sampler2D uRefl;
uniform vec2 uResolution;      // buffer pixels of the main view (registered); the reflection target is half of it
uniform float uQuayZ;
uniform float uTime, uRingTime, uRain, uReflOn, uFlash, uStreak, uDistort, uReflBoost, uReflCap, uHlThr, uHlGain, uHlCap, uSheen;
uniform vec3 uCam, uDeep, uSky, uGlowColor, uTownGlow, uBankGlow;
uniform vec4 uClicks[${MAX_CLICKS}];     // x, z, start time, strength
uniform vec4 uLanterns[${MAX_LANTERNS}]; // x, z, glow, unused
uniform vec4 uBoatA[${MAX_BOATS}];       // centre x, centre z, cos yaw, sin yaw
uniform vec4 uBoatB[${MAX_BOATS}];       // half length, half beam, 1 = used, unused
varying vec3 vWorld;
varying vec4 vRefl;
#include <fog_pars_fragment>

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// One layer of rain rings: one drop per cell per period, centre kept inside the cell so a single cell lookup never
// clips a ring (max radius 0.24 m < 0.3 m margin). Each drop sends out three concentric crests (leading one strongest);
// a crest is a derivative-of-Gaussian whose width follows the pixel footprint of r, so it stays a thin ~1 px line at any
// distance and under foreshortening (an ellipse on screen), never a blob. Slope is low: the ring shows by bending the
// reflection (bright where it crosses a reflected light), not as a lit shape of its own.
vec2 rainLayer(vec2 p, float c, float T, float seed) {
  vec2 cell = floor(p / c);
  vec2 h = hash22(cell + seed);
  vec2 ctr = (cell + 0.3 + 0.4 * h) * c;
  vec2 d = p - ctr;
  float r = length(d) + 1e-4;
  float w = clamp(fwidth(r) * 0.9, 0.004, 0.06);     // before any branch: derivatives need uniform control flow
  float ph = hash12(cell + seed * 1.7);
  float cyc = uRingTime / T + ph;
  float age = fract(cyc) * T;
  float life = ${RING_LIFE.toFixed(2)};
  if (age > life) return vec2(0.0);
  float on = step(1.0 - uRain * ${RING_ON.toFixed(2)}, hash12(cell + floor(cyc) * 1.37 + seed * 3.1));
  r += 0.003 * sin(atan(d.y, d.x) * 5.0 + seed * 7.0);          // not a perfect circle
  float R0 = 0.015 + age * 0.28;
  float fade = (1.0 - age / life) * (1.0 - age / life);
  float s = 0.0;
  for (int k = 0; k < 3; k++) {
    float Rk = R0 - float(k) * 0.045;
    if (Rk <= 0.0) break;
    float x = (r - Rk) / w;
    s += (k == 0 ? 1.0 : k == 1 ? 0.55 : 0.3) * (-x) * exp(0.5 - 0.5 * x * x);
  }
  return on * ${RING_SLOPE.toFixed(3)} * s * fade * d / r;
}

vec2 clickRipples(vec2 p) {
  vec2 g = vec2(0.0);
  for (int i = 0; i < ${MAX_CLICKS}; i++) {
    vec4 c = uClicks[i];
    float age = uTime - c.z;
    if (age < 0.0 || age > 5.0 || c.w <= 0.0) continue;
    vec2 d = p - c.xy;
    float r = length(d) + 1e-4;
    r += 0.01 * sin(atan(d.y, d.x) * 4.0 + float(i));
    float front = 0.62 * age;
    float x = r - front;
    float env = exp(-x * x / 0.09);
    float att = exp(-age * 0.7) / (1.0 + r * 1.2);
    float dh = 0.0;
    for (int k = 1; k <= 3; k++) {
      float kk = 22.0 * float(k);
      dh += 0.011 / float(k) * kk * cos(kk * x - float(k)) ;
    }
    g += c.w * dh * env * att * d / r;
  }
  return g;
}

vec2 baseWaves(vec2 p, float detail) {
  // gentle current and wind chop: analytic directional sines (slope = a k cos)
  vec2 g = vec2(0.0);
  vec2 D1 = normalize(vec2(-1.0, 0.25)), D2 = normalize(vec2(-0.6, -0.8)), D3 = normalize(vec2(0.3, 1.0));
  g += 0.022 * cos(dot(D1, p) * 2.1 - uTime * 1.3) * D1;
  g += 0.018 * cos(dot(D2, p) * 3.7 - uTime * 1.9 + 1.3) * D2;
  g += 0.014 * cos(dot(D3, p) * 6.3 - uTime * 2.6 + 4.1) * D3;
  // mid-frequency chop: breaks the long reflected streaks into dashes (as on a real river at night)
  vec2 D7 = normalize(vec2(0.15, 1.0)), D8 = normalize(vec2(-0.7, 0.7));
  float mid = 1.0 - smoothstep(0.08, 0.3, length(fwidth(p)));
  g += mid * 0.022 * cos(dot(D7, p) * 11.0 - uTime * 3.1 + 0.7) * D7;
  g += mid * 0.016 * cos(dot(D8, p) * 15.5 - uTime * 3.7 + 2.9) * D8;
  // capillary term: only near the camera, it would alias into moire far away
  if (detail > 0.001) {
    vec2 D4 = normalize(vec2(0.8, 0.5)), D5 = normalize(vec2(-0.4, 0.9)), D6 = normalize(vec2(-0.95, -0.2));
    g += detail * 0.03 * cos(dot(D4, p) * 41.0 - uTime * 6.0) * D4;
    g += detail * 0.026 * cos(dot(D5, p) * 57.0 - uTime * 7.3 + 2.0) * D5;
    g += detail * 0.02 * cos(dot(D6, p) * 73.0 - uTime * 8.1 + 5.0) * D6;
  }
  return g;
}

void main() {
  vec2 p = vWorld.xz;
  float fw = length(fwidth(p));                 // pixel footprint in metres
  float ringFade = 1.0 - smoothstep(${RING_FADE_A.toFixed(3)}, ${RING_FADE_B.toFixed(3)}, fw);
  float capFade = 1.0 - smoothstep(0.006, 0.022, fw);

  vec2 gb = baseWaves(p, capFade);
  gb += clickRipples(p) * (1.0 - smoothstep(0.03, 0.12, fw) * 0.6);
  // ring layers are evaluated unconditionally (fwidth inside needs uniform control flow); uRain = 0 switches them off
  vec2 rr = rainLayer(p, 1.0, 1.1, 0.0) + rainLayer(p + 0.37, 0.85, 0.93, 11.0);
#if RING_LAYERS > 2
  rr += rainLayer(p + vec2(0.61, 0.13), 1.2, 1.27, 23.0);
#endif
#if RING_LAYERS > 3
  rr += rainLayer(p + vec2(0.17, 0.71), 0.7, 0.81, 37.0);
#endif
  vec2 g = gb + rr * ringFade * (1.0 - 0.5 * smoothstep(0.03, 0.12, fw));

  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 Nb = normalize(vec3(-gb.x, 1.0, -gb.y));
  vec3 V = normalize(uCam - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  vec3 refl = uSky, streak = vec3(0.0);
  if (uReflOn > 0.5) {
    // wobble: the ripple normal shifts the lookup mostly sideways (a light's streak sways and breaks, it does not jump)
    vec2 uv = vRefl.xy / vRefl.w + N.xz * vec2(uDistort * 1.5, uDistort * 0.5);
    float rough = clamp(length(gb) * 6.0 + uRain * 0.15, 0.0, 1.0);
    float halfLen = uStreak * (0.6 + 0.8 * rough);           // half length of the vertical streak, in uv
    // per-pixel jitter of the tap positions: a smooth streak instead of a ladder of copies
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    vec3 acc = vec3(0.0), hl = vec3(0.0), hlm = vec3(0.0); float wsum = 0.0;
    for (int j = 0; j < STREAK_TAPS; j++) {
      float o = (float(j) + 0.5 + jit) / float(STREAK_TAPS) * 2.0 - 1.0;   // -1..1 along the streak
      float w = exp(-o * o * 2.2);                                         // brighter core, soft tail
      vec2 q = clamp(uv + vec2(0.0, o * halfLen), vec2(0.001), vec2(0.999));
      vec3 sm = texture2D(uRefl, q).rgb;
      acc += sm * w; hl += max(sm - uHlThr, 0.0) * w; hlm = max(hlm, max(sm - uHlThr, 0.0) * w); wsum += w;
    }
    vec3 c0 = texture2D(uRefl, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
    refl = mix(c0, acc / wsum, 0.7);
    // a rippled surface shows a light as many small glints, each a full (gain <= 1) image of it: the streak keeps the
    // brightest tap's light (weighted by the tail) instead of only the average, so a long column is not diluted
    streak = mix(hl / wsum, hlm, 0.7);
    // round 5: ~10 % less saturated (the mirrored lights read cleaner, less sticker-like), and the image fades away from
    // the quay edge: the facade's mirror is strongest where the water meets the wall and thins toward the camera
    float qd = smoothstep(2.0, 14.0, abs(vWorld.z - uQuayZ));
    float fadeQ = 1.0 - 0.25 * qd;
    refl = mix(vec3(dot(refl, vec3(0.2126, 0.7152, 0.0722))), refl, 0.9);
    streak = mix(vec3(dot(streak, vec3(0.2126, 0.7152, 0.0722))), streak, 0.9) * fadeQ;
    refl = mix(uSky, refl, fadeQ);
  }

  vec3 deep = uDeep * (1.0 + uFlash * 2.5);
  vec3 col = deep * (1.0 - F) + refl * min(F * uReflBoost, uReflCap);
  // lights are far brighter than the frame can hold: their streaks keep a floor reflectance so they read near the
  // camera, capped so mirror + floor stay <= 1 (never brighter than the source)
  col += streak * min(uHlGain * max(F, ${HL_FLOOR.toFixed(3)}), uHlCap);
  // grazing sheen of the sky and the town glow, seen in the reflected direction: makes the far water read as a
  // surface and lets the rain rings catch light near the camera (a tilted ring facet reflects the horizon glow)
  vec3 R = reflect(-V, Nb);        // base waves only: rain rings must not catch the warm glow as orange blobs
  float hor = exp(-max(R.y, 0.0) * 7.0);
  vec2 rh = normalize(R.xz + 1e-5);
  vec3 sheen = uSky * 0.5 + hor * (uTownGlow * (0.3 + 0.7 * max(-rh.y, 0.0)) + uBankGlow * max(rh.y, 0.0));
  col += sheen * F * uSheen;
  // near the camera a ring crest tilted toward the viewer catches the cool sky / far bank as a thin pale line (cool only,
  // so no orange blobs); gone by a footprint of 7 cm, where the crest would be sub-pixel
  float crest = clamp(length(rr) * ringFade / ${RING_SLOPE.toFixed(3)}, 0.0, 1.0);
  col += uBankGlow * crest * crest * (1.0 - smoothstep(0.02, 0.07, fw)) * ${RING_LIT.toFixed(3)};

  // warm pools of light under the floating lanterns (paper and candle light the water body)
  for (int i = 0; i < ${MAX_LANTERNS}; i++) {
    vec4 L = uLanterns[i];
    if (L.z <= 0.0) continue;
    vec2 d = p - L.xy;
    float r2 = dot(d, d);
    col += uGlowColor * L.z * 0.035 / (0.03 + r2 * 6.0);
  }
  // flash sheen of the sky on the whole surface
  col += uSky * uFlash * 6.0 * F;

  // a floating hull displaces the water: no water surface inside it. Footprint = a superellipse along the hull (pointed
  // ends, full middle), a little inside the outer planking. Tested last so the derivatives above stay in uniform flow.
  for (int i = 0; i < ${MAX_BOATS}; i++) {
    vec4 A = uBoatA[i], B = uBoatB[i];
    if (B.z < 0.5) continue;
    vec2 d = p - A.xy;
    float u = (d.x * A.z - d.y * A.w) / B.x, v = (d.x * A.w + d.y * A.z) / B.y;
    if (pow(abs(u), 2.2) + v * v < 1.0) discard;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ---------------------------------------------------------------- flower lanterns (hoa dang)
function lotusGeometry(THREE) {
  // Paper lotus cup ~0.24 m across: a base disc, 8 outer petals, 6 inner petals. Vertex colour = how much candle light
  // shines through the paper there (bright at the base inside, darker at the tips).
  const pos = [], col = [], idx = [];
  const add = (x, y, z, glow) => { pos.push(x, y, z); col.push(glow, glow, glow); return pos.length / 3 - 1; };
  // base disc
  const c0 = add(0, 0.012, 0, 1.6);
  const ring = [];
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; ring.push(add(Math.cos(a) * 0.07, 0.012, Math.sin(a) * 0.07, 1.1)); }
  for (let i = 0; i < 10; i++) idx.push(c0, ring[(i + 1) % 10], ring[i]);
  const petal = (angle, r0, len, width, tilt, lift, glowBase, glowTip) => {
    const NU = 4, NW = 3, grid = [];
    for (let iu = 0; iu <= NU; iu++) {
      const u = iu / NU, row = [];
      const halfW = width * Math.pow(Math.sin(Math.PI * Math.min(0.98, 0.15 + 0.85 * u)), 0.8) * (1 - 0.65 * u * u);
      for (let iw = 0; iw <= NW; iw++) {
        const w = (iw / NW) * 2 - 1;
        const rr = r0 + len * u * Math.cos(tilt);
        const yy = 0.012 + len * u * Math.sin(tilt) + lift * u * u - Math.abs(w) * 0.008 * (1 - u);
        const cup = 1 - 0.25 * w * w;              // petal curls inward a little
        const lx = rr * cup, lz = w * halfW;
        const x = Math.cos(angle) * lx - Math.sin(angle) * lz;
        const z = Math.sin(angle) * lx + Math.cos(angle) * lz;
        row.push(add(x, yy, z, glowBase + (glowTip - glowBase) * u));
      }
      grid.push(row);
    }
    for (let iu = 0; iu < NU; iu++) for (let iw = 0; iw < NW; iw++) {
      const a = grid[iu][iw], b = grid[iu + 1][iw], c = grid[iu + 1][iw + 1], d = grid[iu][iw + 1];
      idx.push(a, b, c, a, c, d);
    }
  };
  for (let i = 0; i < 8; i++) petal(i / 8 * Math.PI * 2, 0.05, 0.085, 0.034, 0.55, 0.03, 1.0, 0.45);
  for (let i = 0; i < 6; i++) petal((i + 0.5) / 6 * Math.PI * 2, 0.025, 0.06, 0.026, 1.0, 0.02, 1.8, 0.9);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const GLOW_VERT = /* glsl */`
attribute vec2 aCorner;
attribute vec4 iGlow;   // x, y, z, phase
uniform float uTime, uSize;
varying vec2 vUv;
varying float vFlicker;
#include <fog_pars_vertex>
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = iGlow.xyz + (right * aCorner.x + up * aCorner.y) * uSize;
  vUv = aCorner;
  float ph = iGlow.w;
  vFlicker = 0.85 + 0.1 * sin(uTime * 9.0 + ph * 13.0) + 0.05 * sin(uTime * 23.0 + ph * 5.0);
  vec4 mvPosition = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const GLOW_FRAG = /* glsl */`
uniform vec3 uColor;
varying vec2 vUv;
varying float vFlicker;
#include <fog_pars_fragment>
void main() {
  float r2 = dot(vUv, vUv);
  float halo = 0.12 / (0.12 + r2 * 18.0) * (1.0 - smoothstep(0.6, 1.0, r2));
  vec2 f = vUv * vec2(5.0, 2.6) - vec2(0.0, 0.25);
  float flame = exp(-dot(f, f) * 3.0);
  vec3 c = uColor * (halo * 0.9 + flame * 3.5) * vFlicker;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export async function create(ctx) {
  const { THREE, renderer, scene, camera } = ctx;
  const q = ctx.q || 'med';
  const params = ctx.params || new URLSearchParams(location.search);
  const L = ctx.layout || {};
  const waterY = Number.isFinite(L.waterY) ? L.waterY : -1.1;
  const quayZ = Number.isFinite(L.quayEdge) ? L.quayEdge : 0;
  const rand = mulberry32(((ctx.seed ?? 11) * 7919 + 101) >>> 0);
  const lin = (hex) => new THREE.Color(hex);      // THREE.Color(hex) converts sRGB hex to linear working space

  // ---------------------------------------------------------------- reflection target and mirror camera
  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 };
  let target = new THREE.WebGLRenderTarget(16, 16, rtOpts);
  target.texture.generateMipmaps = false;
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.matrixAutoUpdate = true;
  const texMat = new THREE.Matrix4();
  const tmp = {
    camPos: new THREE.Vector3(), view: new THREE.Vector3(), look: new THREE.Vector3(), tgt: new THREE.Vector3(),
    rot: new THREE.Matrix4(), plane: new THREE.Plane(), clip: new THREE.Vector4(), qv: new THREE.Vector4(),
    normal: new THREE.Vector3(0, 1, 0), pos: new THREE.Vector3(0, waterY, 0), size: new THREE.Vector2(),
    hit: new THREE.Vector3(), m4: new THREE.Matrix4(), obj: new THREE.Object3D(), color: new THREE.Color(),
  };

  // ---------------------------------------------------------------- water mesh
  const taps = q === 'low' ? 8 : q === 'high' ? 16 : 12;
  const ringLayers = q === 'low' ? 2 : q === 'high' ? 4 : 3;
  const clicks = Array.from({ length: MAX_CLICKS }, () => new THREE.Vector4(0, 0, -100, 0));
  const lanternU = Array.from({ length: MAX_LANTERNS }, () => new THREE.Vector4(0, 0, 0, 0));
  const boatA = Array.from({ length: MAX_BOATS }, () => new THREE.Vector4(0, 0, 1, 0));
  const boatB = Array.from({ length: MAX_BOATS }, () => new THREE.Vector4(1, 1, 0, 0));
  const syncBoats = () => {
    const bs = ((ctx.layout || {}).boats || []).slice(0, MAX_BOATS);
    bs.forEach((b, i) => {
      // the hull's yaw turns its length (local x) in the xz plane; same convention as town.js (rotation.y)
      const c = Math.cos(b.yaw || 0), sn = Math.sin(b.yaw || 0);
      // hull axis: u = d.x cos - d.z sin, v = d.x sin + d.z cos (town.js turns the hull by rotation.y = yaw)
      boatA[i].set(b.x, b.z, c, sn);
      // the hull's own waterline (town.js), a hair inside the outer planking: 3 % in, between the inner and outer shells
      const wl = b.waterline || { halfLen: b.length * 0.4, halfBeam: (b.beam || 1.5) * 0.37 };
      boatB[i].set(wl.halfLen * 0.985, wl.halfBeam * 0.97, 1, 0);
    });
    return bs.length;
  };
  let boatsCut = syncBoats();
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uRefl: { value: null }, uResolution: { value: new THREE.Vector2(1, 1) }, uTexMat: { value: new THREE.Matrix4() },
    uTime: { value: 0 }, uRingTime: { value: 0 }, uRain: { value: 1 }, uReflOn: { value: 1 }, uFlash: { value: 0 },
    uStreak: { value: STREAK_HALF_UV }, uDistort: { value: 0.04 }, uQuayZ: { value: Number.isFinite((ctx.layout || {}).quayEdge) ? ctx.layout.quayEdge : 0 }, uReflBoost: { value: REFL_BOOST }, uReflCap: { value: REFL_CAP },
    uHlThr: { value: 0.2 }, uHlGain: { value: HL_GAIN }, uHlCap: { value: HL_CAP }, uSheen: { value: 0.6 },
    uTownGlow: { value: lin(0xffb070).multiplyScalar(0.55) }, uBankGlow: { value: lin(0xa0b8d8).multiplyScalar(0.25) },
    uCam: { value: new THREE.Vector3() }, uDeep: { value: lin(0x0f1c2b) }, uSky: { value: lin(0x13233d).multiplyScalar(0.6) },
    uGlowColor: { value: lin(0xffb55a) },
    uClicks: { value: clicks }, uLanterns: { value: lanternU },
    uBoatA: { value: boatA }, uBoatB: { value: boatB },
  }]);
  // UniformsUtils.merge clones values: re-link the arrays and vectors we mutate
  uniforms.uClicks.value = clicks; uniforms.uLanterns.value = lanternU; uniforms.uBoatA.value = boatA; uniforms.uBoatB.value = boatB;
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: FRAG, fog: true,
    defines: { STREAK_TAPS: taps, RING_LAYERS: ringLayers },
  });
  mat.extensions = mat.extensions || {};
  uniforms.uRefl.value = target.texture;
  if (ctx.registerResolution) ctx.registerResolution(uniforms.uResolution, 'water.uResolution');

  const x0 = -130, x1 = 70, z0 = quayZ, z1 = 38;
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate((x0 + x1) / 2, waterY, (z0 + z1) / 2);
  const water = new THREE.Mesh(geo, mat);
  water.name = 'fx.water';
  water.userData.fx = true; water.userData.noReflect = true;
  water.frustumCulled = false;
  scene.add(water);

  // ---------------------------------------------------------------- objects hidden from the mirror
  let hideList = [], hideScanAt = -1;
  const scanHidden = (t) => {
    hideList = [];
    scene.traverse((o) => { if (o.userData && o.userData.noReflect && o.visible) hideList.push(o); });
    hideScanAt = t;
  };

  let reflRendersThisFrame = 0, reflRenders = 0, reflEnabled = params.get('refl') !== '0';
  let lastRenderedFrame = -1, frameNo = 0;

  function renderReflection(r, sc, cam) {
    if (!reflEnabled || cam === mirrorCam || !cam.isPerspectiveCamera) return;
    if (lastRenderedFrame === frameNo) return;              // once per frame, whatever the post chain does
    lastRenderedFrame = frameNo;
    cam.updateMatrixWorld();
    tmp.camPos.setFromMatrixPosition(cam.matrixWorld);
    tmp.view.subVectors(tmp.pos, tmp.camPos);
    if (tmp.view.dot(tmp.normal) > 0) return;               // camera under the water: nothing to mirror
    tmp.view.reflect(tmp.normal).negate().add(tmp.pos);
    tmp.rot.extractRotation(cam.matrixWorld);
    tmp.look.set(0, 0, -1).applyMatrix4(tmp.rot).add(tmp.camPos);
    tmp.tgt.subVectors(tmp.pos, tmp.look).reflect(tmp.normal).negate().add(tmp.pos);
    mirrorCam.position.copy(tmp.view);
    mirrorCam.up.set(0, 1, 0).applyMatrix4(tmp.rot).reflect(tmp.normal);
    mirrorCam.lookAt(tmp.tgt);
    mirrorCam.far = cam.far; mirrorCam.near = cam.near;
    mirrorCam.layers.mask = cam.layers.mask;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy(cam.projectionMatrix);
    mirrorCam.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    texMat.multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
    uniforms.uTexMat.value.copy(texMat);
    // oblique near plane at the water surface (Lengyel): nothing under the water shows in the mirror
    tmp.plane.setFromNormalAndCoplanarPoint(tmp.normal, tmp.pos).applyMatrix4(mirrorCam.matrixWorldInverse);
    tmp.clip.set(tmp.plane.normal.x, tmp.plane.normal.y, tmp.plane.normal.z, tmp.plane.constant);
    const e = mirrorCam.projectionMatrix.elements;
    tmp.qv.set((Math.sign(tmp.clip.x) + e[8]) / e[0], (Math.sign(tmp.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    tmp.clip.multiplyScalar(2 / tmp.clip.dot(tmp.qv));
    e[2] = tmp.clip.x; e[6] = tmp.clip.y; e[10] = tmp.clip.z + 1 - 0.003; e[14] = tmp.clip.w;

    // size: half of whatever the main view is drawn into (canvas buffer or the post chain's target)
    const cur = r.getRenderTarget();
    if (cur) tmp.size.set(cur.width, cur.height); else r.getDrawingBufferSize(tmp.size);
    const w = Math.max(1, Math.round(tmp.size.x * REFLECTION_SCALE)), h = Math.max(1, Math.round(tmp.size.y * REFLECTION_SCALE));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    if (!ctx.registerResolution) uniforms.uResolution.value.copy(tmp.size);

    const xr = r.xr.enabled, shadowAuto = r.shadowMap.autoUpdate;
    r.xr.enabled = false; r.shadowMap.autoUpdate = false;     // reuse this frame's shadow maps
    for (let i = 0; i < hideList.length; i++) hideList[i].visible = false;
    water.visible = false;
    r.setRenderTarget(target);
    r.state.buffers.depth.setMask(true);
    if (r.autoClear === false) r.clear();
    r.render(sc, mirrorCam);
    water.visible = true;
    for (let i = 0; i < hideList.length; i++) hideList[i].visible = true;
    r.xr.enabled = xr; r.shadowMap.autoUpdate = shadowAuto;
    r.setRenderTarget(cur);
    const vp = cam.viewport; if (vp !== undefined) r.state.viewport(vp);
    reflRendersThisFrame++; reflRenders++;
  }
  water.onBeforeRender = (r, sc, cam) => renderReflection(r, sc, cam);

  // ---------------------------------------------------------------- flower lanterns
  const nLanterns = q === 'low' ? 8 : q === 'high' ? 16 : 12;
  const flowSpeed = 0.11;               // m/s toward -x (the current)
  const xMin = -48, xMax = 24, span = xMax - xMin;
  const palette = [0xffd9a0, 0xff9a7a, 0xffb0c8, 0xffe8c0, 0xff8a5a, 0xffc070].map((h) => new THREE.Color(h));
  const lanterns = [];
  for (let i = 0; i < nLanterns; i++) {
    lanterns.push({
      x0: xMin + rand() * span, z0: 4.2 + rand() * 13.5, ph: rand() * Math.PI * 2,
      speed: flowSpeed * (0.8 + 0.4 * rand()), color: palette[Math.floor(rand() * palette.length)],
      glow: 0.7 + 0.5 * rand(),
    });
  }
  const cupGeo = lotusGeometry(THREE);
  const cupMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
  const cups = new THREE.InstancedMesh(cupGeo, cupMat, nLanterns);
  cups.name = 'fx.flowerLanterns';
  cups.userData.fx = true;
  cups.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < nLanterns; i++) cups.setColorAt(i, lanterns[i].color);
  cups.frustumCulled = false;
  scene.add(cups);

  const glowGeo = new THREE.InstancedBufferGeometry();
  glowGeo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
  glowGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const glowArr = new Float32Array(nLanterns * 4);
  const glowAttr = new THREE.InstancedBufferAttribute(glowArr, 4);
  glowAttr.setUsage(THREE.DynamicDrawUsage);
  glowGeo.setAttribute('iGlow', glowAttr);
  glowGeo.instanceCount = nLanterns;
  const glowMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uSize: { value: 0.22 }, uColor: { value: lin(0xffb55a) },
    }]),
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, fog: true,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const glows = new THREE.Mesh(glowGeo, glowMat);
  glows.name = 'fx.flowerGlow';
  glows.userData.fx = true;
  glows.frustumCulled = false;
  glows.renderOrder = 5;
  scene.add(glows);

  function placeLanterns(t, tm) {
    for (let i = 0; i < nLanterns; i++) {
      const l = lanterns[i];
      let x = l.x0 - l.speed * tm;
      x = xMin + (((x - xMin) % span) + span) % span;
      const z = l.z0 + 0.35 * Math.sin(0.045 * tm + l.ph);
      const edge = Math.min(1, (x - xMin) / 3, (xMax - x) / 3);          // shrink in and out at the ends of the run
      const s = Math.max(0.001, edge);
      const bob = 0.006 * Math.sin(1.4 * t + l.ph) * (ctx.reduced ? 0.3 : 1);
      tmp.obj.position.set(x, waterY + bob, z);
      tmp.obj.rotation.set(0.04 * Math.sin(1.1 * t + l.ph * 2), l.ph * 3 + 0.06 * tm, 0.04 * Math.cos(0.9 * t + l.ph));
      tmp.obj.scale.setScalar(s);
      tmp.obj.updateMatrix();
      cups.setMatrixAt(i, tmp.obj.matrix);
      const fl = 0.88 + 0.08 * Math.sin(t * 8.3 + l.ph * 11) + 0.04 * Math.sin(t * 19.7 + l.ph * 3);
      tmp.color.copy(l.color).multiplyScalar(l.glow * fl * s);
      cups.setColorAt(i, tmp.color);
      glowArr[i * 4] = x; glowArr[i * 4 + 1] = waterY + 0.055 + bob; glowArr[i * 4 + 2] = z; glowArr[i * 4 + 3] = l.ph;
      lanternU[i].set(x, z, l.glow * s * fl, 0);
    }
    for (let i = nLanterns; i < MAX_LANTERNS; i++) lanternU[i].set(0, 0, 0, 0);
    cups.instanceMatrix.needsUpdate = true;
    if (cups.instanceColor) cups.instanceColor.needsUpdate = true;
    glowAttr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- rain on/off (shared toggle with rain.js)
  let rainTarget = params.get('rain') === '0' ? 0 : 1, rain = rainTarget;
  let clickIdx = 0, clicksTotal = 0;
  const onToggle = (d) => {
    if (!d) return;
    if (d.key === 'rain') rainTarget = d.value ? 1 : 0;
    if (d.key === 'reflection') reflEnabled = !!d.value;
  };
  if (ctx.events && ctx.events.on) ctx.events.on('toggle', onToggle);

  // Rain rings alive on water the camera sees within 15 m, at a pixel footprint where the shader keeps them
  // (same fade as RING_FADE in the shader). Analytic: visible area x drop density x share of time a ring is alive.
  const RING_FADE = [RING_FADE_A, RING_FADE_B], RING_CELLS = [1.0, 0.85, 1.2, 0.7].slice(0, ringLayers), RING_T = [1.1, 0.93, 1.27, 0.81];
  function ringsVisible() {
    camera.updateMatrixWorld();
    const cp = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), v = new THREE.Vector3();
    const hgt = cp.y - waterY;
    if (hgt <= 0 || rain < 0.02) return { rings: 0, area: 0 };
    renderer.getDrawingBufferSize(tmp.size);
    const focal = tmp.size.y * 0.5 / Math.tan((camera.fov || 50) * Math.PI / 360);
    let area = 0;
    const st = 0.5;
    for (let x = -15; x <= 15; x += st) for (let z = -15; z <= 15; z += st) {
      const wx = cp.x + x, wz = cp.z + z;
      if (wz <= quayZ + 0.05 || wz >= z1 || wx <= x0 || wx >= x1) continue;
      const d = Math.hypot(x, z, hgt);
      if (d > 15) continue;
      v.set(wx, waterY, wz).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
      const across = d / focal, along = across / Math.max(hgt / d, 0.05);
      const fw = Math.hypot(across, along);
      const fade = 1 - Math.min(1, Math.max(0, (fw - RING_FADE[0]) / (RING_FADE[1] - RING_FADE[0])));
      if (fade > 0.5) area += st * st;
    }
    let density = 0;
    RING_CELLS.forEach((c, i) => { density += (1 / (c * c)) * (RING_ON * rain) * Math.min(1, RING_LIFE / RING_T[i]); });
    return { rings: Math.round(area * density), area: +area.toFixed(1) };
  }

  function reflGainMax() {
    const u = uniforms; let m = 0;
    for (let i = 0; i <= 100; i++) {
      const F = i / 100;
      m = Math.max(m, Math.min(F * u.uReflBoost.value, u.uReflCap.value) + Math.min(u.uHlGain.value * Math.max(F, HL_FLOOR), u.uHlCap.value));
    }
    return m;
  }

  let clock = 0, ringClock = 0, lastT = 0;
  const ray = new THREE.Ray();

  return {
    update(dt, t) {
      frameNo++;
      lastT = t;
      const reduced = !!ctx.reduced;
      clock += dt;
      ringClock += dt * (reduced ? 0.5 : 1);
      rain += (rainTarget - rain) * (1 - Math.pow(0.25, dt));     // ~2 s ease (variants.md §6)
      if (hideScanAt < 0 || clock - hideScanAt > 1.0) scanHidden(clock);
      const flash = (ctx.fx && Number.isFinite(ctx.fx.flash)) ? ctx.fx.flash : 0;

      camera.updateMatrixWorld();
      uniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      uniforms.uTime.value = clock * (reduced ? 0.6 : 1);
      uniforms.uRingTime.value = ringClock;
      uniforms.uRain.value = rain;
      uniforms.uFlash.value = flash;
      uniforms.uReflOn.value = reflEnabled ? 1 : 0;
      glowMat.uniforms.uTime.value = clock;
      placeLanterns(clock, clock * (reduced ? 0.5 : 1));

      // click on the water: a ripple and an 'interact' event
      const P = ctx.pointer;
      if (P && P.clicked && P.ray) {
        ray.copy(P.ray.ray);
        const dy = ray.direction.y;
        if (dy < -1e-4) {
          const s = (waterY - ray.origin.y) / dy;
          tmp.hit.copy(ray.direction).multiplyScalar(s).add(ray.origin);
          let blocked = false;
          if (typeof P.hit === 'function') {
            try {
              const hits = P.hit(scene.children.filter((o) => o !== water && !o.userData.fx && o.visible));
              const first = Array.isArray(hits) ? hits[0] : hits;
              if (first && first.distance !== undefined && first.distance < s - 0.05) blocked = true;
            } catch (err) { /* pointer helper without a hit test: accept the water hit */ }
          }
          if (!blocked && tmp.hit.z > quayZ + 0.05 && tmp.hit.z < z1 && tmp.hit.x > x0 && tmp.hit.x < x1) {
            clicks[clickIdx].set(tmp.hit.x, tmp.hit.z, clock * (reduced ? 0.6 : 1), 1);
            clickIdx = (clickIdx + 1) % MAX_CLICKS; clicksTotal++;
            if (ctx.events && ctx.events.emit) ctx.events.emit('interact', { what: 'water', point: tmp.hit.clone() });
          }
        }
      }
      reflRendersThisFrame = 0;
    },
    check() {
      renderer.getDrawingBufferSize(tmp.size);
      const rv = ringsVisible();
      return {
        rippleRingsVisible: rv.rings, rippleRingArea: rv.area,
        reflectionScale: REFLECTION_SCALE,
        hullsCut: boatB.filter((v) => v.z > 0.5 && v.x > 0.5 && v.y > 0.3).length,
        waterInsideHulls: Math.max(0, ((ctx.layout || {}).boats || []).length - boatB.filter((v) => v.z > 0.5 && v.x > 0.5 && v.y > 0.3).length),
        reflectionSize: [target.width, target.height],
        reflectionMeasuredScale: tmp.size.x ? +(target.width / tmp.size.x).toFixed(3) : null,
        reflectionRenders: reflRenders,
        reflectionOn: reflEnabled,
        rippleClicks: clicksTotal,
        rainRings: +rain.toFixed(3),
        flowerLanterns: nLanterns,
        streakTaps: taps, streakHalfPx: Math.round(STREAK_HALF_UV * tmp.size.y),
        // max over Fresnel 0..1 of the gain the shader applies to reflected light (mirror + highlight floor), <= 1
        reflectionGainMax: +reflGainMax().toFixed(3),
      };
    },
    // test hook: start a ripple at a world point (scripted runs)
    ripple(x, z) { clicks[clickIdx].set(x, z, clock * (ctx.reduced ? 0.6 : 1), 1); clickIdx = (clickIdx + 1) % MAX_CLICKS; clicksTotal++; },
    dispose() {
      if (ctx.events && ctx.events.off) ctx.events.off('toggle', onToggle);
      scene.remove(water, cups, glows);
      geo.dispose(); mat.dispose(); target.dispose();
      cupGeo.dispose(); cupMat.dispose(); cups.dispose();
      glowGeo.dispose(); glowMat.dispose();
    },
    onContextRestored() {
      const w = target.width, h = target.height;
      target.dispose();
      target = new THREE.WebGLRenderTarget(w, h, rtOpts);
      target.texture.generateMipmaps = false;
      uniforms.uRefl.value = target.texture;
      lastRenderedFrame = -1;
    },
  };
}
