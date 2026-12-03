// Hand-painted anime background shaders (round 2, SCENE-BRIEF 8.1): each mass has a warm lit side and a cool shadow side (teal, not grey),
// a soft but clear light/shadow boundary broken by "brush strokes" — noise attached to the object (the tree's local frame) or to the world (ground), NOT
// to the screen ⇒ strokes do not swim when the camera moves. One fog formula for every material; trees also get "layered fog"
// by root distance (a whole tree at one fog level, changing in soft steps) ⇒ distant trees become flat silhouette layers fading like a backdrop.
// Shader time: uTime = t mod 240 s; every frequency is a multiple of 1/240 Hz ⇒ the wrap is invisible (seamless even after 10 hours).
// World coordinates in the shader are origin-shifted (the origin is a multiple of 1024 m); every position-based pattern has a period dividing 1024.
import * as THREE from 'three';

export const TIME_WRAP = 240;

export const COMMON = /* glsl */`
uniform vec3 uSunDir, uSunCol, uSkyAmb, uGndAmb, uRimCol, uHazeWarm, uHazeCool, uHazeSun, uCamPos;
uniform float uFogDist, uFogEnd, uTime, uClay, uA2C, uClose;
uniform sampler2D uAtlas, uNoise;
uniform vec2 uAtlasOff;
#define TW 0.02617993877991494
vec4 atlasAt(vec2 xz) { return texture2D(uAtlas, (xz + uAtlasOff) / 512.0); }
vec3 hazeCol(vec3 v) {
  float mu = dot(v, uSunDir);
  vec3 c = mix(uHazeCool, uHazeWarm, smoothstep(-0.4, 0.9, mu));
  return c + uHazeSun * (pow(max(mu, 0.0), 14.0) + 1.2 * pow(max(mu, 0.0), 220.0));
}
// round 3: in the forest, distant fog "closes" into dark teal masses (colors from the reference image: background #335141 … #517d6b), only the sun side
// stays bright (a bright streak deep in the middle of the frame, #abbe7b); the sky only shows through high canopy gaps
vec3 hazeC(vec3 v) {
  vec3 h = hazeCol(v); float mu = dot(v, uSunDir);
  vec3 dark = vec3(0.035, 0.085, 0.065) + vec3(0.33, 0.4, 0.14) * pow(max(mu, 0.0), 6.0) * 0.8;
  return mix(h, dark, uClose * (1.0 - 0.3 * smoothstep(0.6, 0.97, mu)) * (1.0 - smoothstep(0.2, 0.55, v.y)));
}
float fogAmt(float L) { return max(1.0 - exp(-pow(max(L - 2.5, 0.0) / uFogDist, 1.15)), smoothstep(uFogEnd - 32.0, uFogEnd, L)); }
float fogLow(vec3 wp, float L) { return 1.0 - 0.3 * smoothstep(6.0, 22.0, wp.y - uCamPos.y + 3.0) * (1.0 - smoothstep(uFogEnd - 40.0, uFogEnd, L)); }
// low-lying fog: high parts (canopy) fog a little less ⇒ the distant canopy stays dark as in the reference image
vec3 applyFog(vec3 col, vec3 wp) { vec3 d = wp - uCamPos; float L = length(d); float f = fogAmt(L) * fogLow(wp, L); return mix(col, hazeC(d / max(L, 1e-4)), f); }
// layered fog for trees: root L in soft steps (one layer per 22 m, transition over the last 30 % of a layer) ⇒ a whole tree at one fog level, trees in the same
// layer flat like one backdrop; near (< 18 m) keeps continuous fog
float stairL(float L) { float x = L / 22.0, f = fract(x); return (floor(x) + smoothstep(0.7, 1.0, f)) * 22.0 + 8.0; }
vec3 applyFogT(vec3 col, vec3 wp, float rootL) {
  vec3 d = wp - uCamPos; float L = length(d);
  float f = mix(fogAmt(L), fogAmt(stairL(rootL)), smoothstep(18.0, 45.0, rootL) * 0.85) * fogLow(wp, L);
  return mix(col, hazeC(d / max(L, 1e-4)), f);
}
// painterly banded shading: br = brush stroke at the point (0..1) shifts the light/shadow threshold; the shadow side gets extra teal
vec3 paint(vec3 alb, vec3 N, vec3 V, float vis, float amb, float rimK, float wrap, float br) {
  float ndl = (dot(N, uSunDir) + wrap) / (1.0 + wrap);
  float th = (br - 0.5) * 0.34;
  float lit = smoothstep(th - 0.06, th + 0.06, ndl) * mix(0.74, 1.0, smoothstep(0.3 + th, 0.72, ndl)) * vis;
  vec3 ambC = mix(uGndAmb, uSkyAmb, N.y * 0.5 + 0.5) * amb;
  vec3 c = alb * (ambC + uSunCol * lit);
  c = mix(c, c * vec3(0.84, 1.03, 1.16), 0.45 * (1.0 - lit) * (1.0 - uClay));
  float fres = smoothstep(0.55, 0.85, 1.0 - clamp(dot(N, V), 0.0, 1.0));
  float back = smoothstep(0.2, 0.75, dot(-V, uSunDir));
  c += uRimCol * fres * back * rimK * (0.3 + 0.7 * vis) * (0.7 + 0.6 * br);
  return c;
}
vec3 toon(vec3 alb, vec3 N, vec3 V, float vis, float amb, float rimK, float wrap) { return paint(alb, N, V, vis, amb, rimK, wrap, 0.5); }
float visBand(float s) { return smoothstep(0.4, 0.56, s); }
// sun dapples with brush-stroke edges (br attached to the world)
float visBrush(float s, float br) { float o = (br - 0.5) * 0.32; return smoothstep(0.4 + o, 0.53 + o, s); }
vec3 clayAlb(vec3 a) { return mix(a, vec3(0.5), uClay); }
`;
// antialiasing for alpha leaf edges: alpha-to-coverage when MSAA is on, otherwise discard (fragment shader only)
export const CUT = /* glsl */`
float cutAlphaT(float a, float t) { if (uA2C > 0.5) { float w = max(fwidth(a), 1e-4); return clamp((a - t) / w + 0.5, 0.0, 1.0); } if (a < t) discard; return 1.0; }
float cutAlpha(float a) { return cutAlphaT(a, 0.5); }
`;

export function makeUniforms() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), C = (r, g, b) => new THREE.Color(r, g, b);
  return {
    uSunDir: { value: V(0, 1, 0) }, uSunCol: { value: C(1.45, 1.3, 0.78) }, uSkyAmb: { value: C(0.18, 0.32, 0.44) }, uGndAmb: { value: C(0.1, 0.13, 0.1) },
    uRimCol: { value: C(1.05, 0.98, 0.45) }, uHazeWarm: { value: C(0.86, 0.8, 0.5) }, uHazeCool: { value: C(0.26, 0.42, 0.48) }, uHazeSun: { value: C(0.7, 0.55, 0.24) },
    uCamPos: { value: V(0, 0, 0) }, uClose: { value: 0 }, uFogDist: { value: 80 }, uFogEnd: { value: 158 }, uTime: { value: 0 }, uClay: { value: 0 }, uA2C: { value: 0 },
    uAtlas: { value: null }, uNoise: { value: null }, uAtlasOff: { value: new THREE.Vector2() },
  };
}

const WIND = /* glsl */`
vec2 wind(vec3 wp, float ph) {
  float a = dot(wp.xz, vec2(0.2270, 0.1289)) ; // 2π·(37, 21)/1024
  float w = sin(uTime * TW * 96.0 + a + ph * 6.283) * 0.6 + sin(uTime * TW * 223.0 + a * 1.7 + ph * 3.1) * 0.4;
  float g = 0.55 + 0.45 * sin(uTime * TW * 31.0 + dot(wp.xz, vec2(0.0429, 0.0245)));  // slow wind gusts: 2π·(7, 4)/1024
  return vec2(0.8, 0.6) * w * g;
}
`;

function mat(uniforms, vs, fs, opts = {}) {
  const m = new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, ...opts });
  return m;
}

// ---------------- chunk static mesh: ground + bushes, saplings, logs, stumps, rocks
// Ground: large color areas with soft hue shifts (low-frequency world noise), sun dapples are bright areas with brush-stroke edges (atlas + world noise).
export function groundMaterial(U) {
  const vs = /* glsl */`${COMMON}${WIND}
  attribute vec2 aMat; attribute float aAO;
  varying vec3 vWP, vN, vCol; varying vec2 vMat; varying float vAO; varying vec2 vUV;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    if (aMat.x > 1.5 && aMat.x < 2.5) wp.xz += wind(wp.xyz, 0.0) * 0.05 * aMat.y;
    vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vCol = color; vMat = aMat; vAO = aAO; vUV = uv;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
  const fs = /* glsl */`${COMMON}
  varying vec3 vWP, vN, vCol; varying vec2 vMat; varying float vAO; varying vec2 vUV;
  void main() {
    vec3 N = normalize(vN), V = normalize(uCamPos - vWP);
    vec4 at = atlasAt(vWP.xz + uSunDir.xz * 0.15);
    vec4 nz = texture2D(uNoise, vWP.xz / 32.0), nz2 = texture2D(uNoise, vWP.xz / 4.0);
    float br = texture2D(uNoise, vWP.xz * vec2(0.125, 0.0625) + 0.31).r * 0.85 + texture2D(uNoise, vWP.xz / 8.0).g * 0.15; // world-space brush strokes (period 8 / 16 m), little grain
    vec3 alb = vCol; float m = vMat.x;
    if (m < 0.5) { // ground: painted color areas (little grain, many patches)
      alb *= 0.86 + 0.26 * nz.r;
      alb = mix(alb, alb * vec3(1.12, 1.0, 0.72), smoothstep(0.5, 0.8, nz.b) * 0.5);   // yellowish patches
      alb = mix(alb, alb * vec3(0.85, 1.05, 1.0), smoothstep(0.55, 0.85, nz.g) * 0.35); // teal-ish patches
      // brush-stroke patches (gouache): two hues with a clear boundary, streaks stretched along world x (period 4 × 16 m)
      float bp = texture2D(uNoise, vWP.xz * vec2(0.25, 0.0625) + 0.17).r;
      alb *= mix(vec3(0.9, 0.96, 1.02), vec3(1.08, 1.04, 0.92), smoothstep(0.47, 0.53, bp));
      // round 3: the forest floor is velvet moss and leaf litter, not a lawn: olive-brown litter patches and bright green moss cushions 1–2 m across, clear boundaries
      float lit_ = texture2D(uNoise, vWP.xz * 0.5 + 0.41).g * 0.6 + texture2D(uNoise, vWP.xz * 0.125 + 0.13).r * 0.4;
      float mossP = texture2D(uNoise, vWP.xz * 0.25 + 0.77).r * 0.7 + texture2D(uNoise, vWP.xz * 0.5).r * 0.3;
      alb = mix(alb, alb * vec3(1.25, 1.0, 0.7), smoothstep(0.52, 0.58, lit_) * 0.55);
      alb = mix(alb, vec3(0.14, 0.27, 0.07), smoothstep(0.55, 0.6, mossP) * 0.6);
    } else if (m < 1.5) { // bark: vertical brush strokes
      float st = texture2D(uNoise, vec2(atan(N.z, N.x) * 0.3, vWP.y * 0.05)).g;
      alb *= 0.78 + 0.44 * st;
    } else if (m < 2.5) { alb *= 0.85 + 0.3 * nz2.r; }
    else if (m < 3.5) { alb *= 0.82 + 0.36 * nz2.g; }
    else if (m < 4.5) { // weathered vermilion painted wood: pale blotchy patches, dark post bases
      float wv = texture2D(uNoise, vWP.xz * 0.5 + vWP.y * vec2(0.13, 0.31)).r;
      alb = mix(alb, alb * vec3(1.25, 1.6, 1.7) + vec3(0.05), smoothstep(0.5, 0.75, wv) * 0.45);
    }
    // moss: top faces of rocks, fallen logs, stumps, stone lanterns (damp forest)
    if ((m > 0.5 && m < 1.5) || (m > 2.5 && m < 3.5)) {
      float mn = texture2D(uNoise, vWP.xz * 0.5 + vWP.y * 0.21).r;
      float mossK = smoothstep(0.2, 0.6, N.y + (mn - 0.5) * 0.8);
      alb = mix(alb, vec3(0.17, 0.33, 0.08) * (0.85 + 0.3 * nz2.g), mossK * (vMat.y < -0.5 ? 0.3 : 1.0)); // stone path: little moss (walked on)
    }
    alb = clayAlb(alb);
    float vis = visBrush(at.r, br);
    float amb = mix(1.0, 0.62, at.g) * mix(vAO, 1.0, m > 2.5 && m < 3.5 ? 0.5 : 0.0) * (m > 2.5 && m < 3.5 ? 1.25 : 1.0); // rocks: fill light from sky / ground (not black blobs)
    float rim = m < 0.5 ? 0.12 : m < 1.5 ? 0.15 : m > 2.5 && m < 3.5 ? 0.25 : 0.7; // thin fallen logs: light back rim (the whole log does not glow like a "plank")
    vec3 c = paint(alb, N, V, vis, amb, rim, m > 1.5 && m < 2.5 ? 0.4 : 0.0, br);
    gl_FragColor = vec4(applyFog(c, vWP), 1.0);
  }`;
  return mat(U, vs, fs, { vertexColors: true });
}

// ---------------- trees (instanced). Forest trees (old broadleaf, geom.js oakGeometry): instanceColor = (tone, trunk radius ratio /
// crown ratio, variant + fractional part = fork height / 22 m). The shader reshapes: the part below the fork scales with the tree's fork height (placement.js raises
// the fork of trees by the flight path so the crown stays ≥ 2 m away), the crown stretches from fork to top, crown width, trunk curvature, clumps kept / dropped.
// VA[v] = (crown width ≤ 1, trunk curvature (m, ≤ 0.9), clump keep ratio, clump size); VB[v] = (moss, vines, bark tone, —).
// lod: 'near' (< 45 m, detail shrinks over 33–45 m), 'mid' (45–104 m, fades over 94–104 m), lone / forest-edge trees: 'broad'.
const OAK_VARIANTS = /* glsl */`
const vec4 VA[8] = vec4[8](vec4(1.0, 0.5, 1.0, 1.0), vec4(0.85, 0.9, 0.9, 1.05), vec4(1.0, 0.2, 0.8, 1.1), vec4(0.78, 0.7, 1.0, 0.92),
                           vec4(0.95, 0.9, 0.72, 1.0), vec4(1.0, 0.6, 0.95, 1.12), vec4(0.82, 0.3, 0.85, 0.96), vec4(0.9, 0.8, 0.78, 1.0));
const vec4 VB[8] = vec4[8](vec4(0.8, 0.3, 0.0, 0.0), vec4(0.5, 0.8, 0.3, 0.0), vec4(1.0, 0.0, 0.6, 0.0), vec4(0.6, 0.5, 0.2, 0.0),
                           vec4(0.9, 0.7, 0.8, 0.0), vec4(0.4, 0.2, 0.4, 0.0), vec4(1.0, 0.9, 0.1, 0.0), vec4(0.7, 0.4, 0.9, 0.0));
`;
export function treeMaterial(U, tex, lod = 'near') {
  const KIND = lod === 'broad' ? 1 : lod === 'bush' ? 2 : 0, LOD = lod === 'mid' ? 1 : 0;
  const vs = /* glsl */`${COMMON}${WIND}${OAK_VARIANTS}
  attribute vec2 aMat; attribute float aAO; attribute vec3 aCtr; attribute vec4 aCl;
  varying vec3 vWP, vN, vCol, vI, vLoc, vR, vU, vOut; varying vec2 vMat, vUV, vCard; varying float vAO, vH, vRootL, vKind, vFade, vVar;
  void main() {
    mat4 im = modelMatrix * instanceMatrix;
    vec3 root = im[3].xyz; float dxz = length(root.xz - uCamPos.xz);
    vRootL = length(root - uCamPos); vFade = 0.0; vCard = vec2(0.0); vR = vec3(0.0); vU = vec3(0.0); vOut = vec3(0.0, 1.0, 0.0);
    ${KIND === 0 ? (LOD === 0 ? 'if (dxz > 45.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } float det = 1.0 - smoothstep(33.0, 45.0, dxz);'
      : 'if (dxz <= 45.0 || dxz > 104.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } float det = 0.0; vFade = smoothstep(94.0, 104.0, dxz);') : KIND === 2 ? 'float det = 1.0 - smoothstep(30.0, 42.0, dxz); if (det <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }' : 'float det = 1.0;'}
    vec3 p = position; float h = aCl.y, kind = aCl.w; bool card = kind < 0.5;
    vec3 cc = aCtr; float csc = 1.0;
    ${KIND === 0 ? `
    int v = int(floor(instanceColor.b)) % 8; float fork = fract(instanceColor.b) * 22.0; vec4 A = VA[v]; vVar = float(v);
    bool keep = h < 0.0 || fract(h * 7.13 + float(v) * 0.618) < A.z;
    float bend = A.y * (instanceColor.r > 0.5 ? 1.0 : -1.0);
    // reshape a canonical point: below the fork scale with the fork, above the fork stretch to the top; crown scales with width; trunk curves with height
    #define REMAP(q) vec3(((q).y > 8.8 ? (q).xz * A.x : (q).xz) + vec2(bend, 0.0) * pow(max(((q).y > 8.8 ? fork + ((q).y - 8.8) * (22.0 - fork) / 13.2 : (q).y * fork / 8.8), 0.0) / 22.0, 2.0), ((q).y > 8.8 ? fork + ((q).y - 8.8) * (22.0 - fork) / 13.2 : (q).y * fork / 8.8)).xzy
    if (kind > 2.5) { p.xz *= instanceColor.g; if (aCl.z > 0.5) p.xz *= mix(0.3, 1.0, det); p = REMAP(p); }
    else if (card) { if (!keep) { card = false; p = vec3(0.0, fork, 0.0); } else { cc = REMAP(aCtr); csc = A.w * (aCl.z > 0.5 ? det : 1.0); } }
    else p = REMAP(p);
    if (card) vOut = normalize(mat3(im) * vec3(cc.x, 0.0, cc.z) + vec3(0.0, 1e-4, 0.0));` : KIND === 2 ? `vVar = 0.0; if (card) { csc = det * (aCl.z > 0.5 ? det : 1.0); vOut = normalize(mat3(im) * (aCtr - vec3(0.0, 0.3, 0.0))); }`
      : `vVar = 0.0; if (card) { csc = aCl.z > 0.5 ? 0.9 : 1.0; vOut = normalize(mat3(im) * (aCtr - vec3(0.0, 6.8, 0.0))); }`}
    vec4 wp;
    if (card) { // camera-facing card: card corners built from the camera right / up axes, scaled by the instance ratio
      vec2 off = (position - aCtr).xy * csc;
      vR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); vU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      wp = im * vec4(cc, 1.0); wp.xyz += vR * off.x * length(im[0].xyz) + vU * off.y * length(im[1].xyz);
      vCard = sign(position.xy - aCtr.xy); p = cc;
    } else wp = im * vec4(p, 1.0);
    float sway = aMat.y * smoothstep(${KIND === 0 ? '7.0, 20.0' : KIND === 1 ? '3.0, 9.0' : '0.1, 1.0'}, p.y);
    float ph = fract(root.x * 0.0371 + root.z * 0.0533);
    wp.xz += wind(wp.xyz, ph) * ${KIND === 0 ? '0.16' : KIND === 1 ? '0.1' : '0.07'} * sway;
    vWP = wp.xyz; vN = normalize(mat3(im) * normal); vCol = color; vMat = aMat; vAO = aAO; vI = instanceColor; vUV = uv; vLoc = p; vKind = card ? 0.0 : max(kind, 0.5);
    vH = wp.y - root.y;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
  const fs = /* glsl */`${COMMON}${CUT}${OAK_VARIANTS}
  uniform sampler2D uTex;
  varying vec3 vWP, vN, vCol, vI, vLoc, vR, vU, vOut; varying vec2 vMat, vUV, vCard; varying float vAO, vH, vRootL, vKind, vFade, vVar;
  void main() {
    vec3 N = normalize(vN), V = normalize(uCamPos - vWP);
    if (vKind < 0.25) { // normals from the clump sphere (seen from the camera) blended with the direction outward from the trunk ⇒ clumps split into painterly areas
      vec2 q = vCard * 0.85; float z = sqrt(max(0.0, 1.0 - dot(q, q)));
      N = normalize(normalize(vR * q.x + vU * q.y + V * z) * 0.7 + normalize(vOut) * 0.5 + vec3(0.0, 0.3, 0.0));
    }
    vec3 alb = vCol; float a = 1.0, br = 0.5, moss = 0.0, leafB = 0.0; bool bark = vMat.x < 1.5;
    vec4 at = atlasAt(vWP.xz + uSunDir.xz * 0.15);
    vec4 B4 = VB[int(vVar + 0.5) % 8];
    if (bark) { // blotchy grey-green bark, vertical brush strokes along the trunk; moss on top faces and the trunk base; vines
      float ang = atan(vLoc.z, vLoc.x);
      float st = texture2D(uNoise, vec2(ang * 0.35, vLoc.y * 0.035 + vI.r)).g;
      br = texture2D(uNoise, vec2(ang * 0.2 + vI.r, vLoc.y * 0.012)).r;
      float mot = texture2D(uNoise, vec2(ang * 0.5 + vI.r * 3.0, vLoc.y * 0.06)).r;
      alb *= (0.82 + 0.36 * st) * mix(vec3(0.86, 0.9, 0.95), vec3(1.08, 1.05, 0.95), smoothstep(0.4, 0.6, mot)) * (0.85 + 0.25 * B4.z);
      float mn = texture2D(uNoise, vec2(ang * 0.6, vLoc.y * 0.08) + vI.r).r;
      moss = smoothstep(0.0, 0.45, N.y + (mn - 0.5) * 1.1) * (0.5 + 0.5 * B4.x) + (1.0 - smoothstep(0.5, 4.0, vH)) * smoothstep(0.3, 0.55, mn) * (0.5 + 0.5 * B4.x)
        + smoothstep(0.5, 0.66, texture2D(uNoise, vec2(ang * 0.3 + 0.2, vLoc.y * 0.05)).r) * 0.55; // moss on top + trunk base + blotches along the trunk
      float vine = smoothstep(0.47, 0.5, texture2D(uNoise, vec2(ang * 0.16 + vLoc.y * 0.045, vLoc.y * 0.01 + vI.r)).g) * (1.0 - smoothstep(0.53, 0.56, texture2D(uNoise, vec2(ang * 0.16 + vLoc.y * 0.045, vLoc.y * 0.01 + vI.r)).g)) * B4.y * step(vH, 12.0);
      moss = clamp(max(moss, vine * 1.2), 0.0, 1.0);
      alb = mix(alb, vec3(0.19, 0.33, 0.12) * (0.85 + 0.3 * st), moss * 0.85);
    } else if (vKind < 0.25) { // painted leaf clump: flat dark teal mass, leaf strokes (texture G) only where the sun hits
      vec4 tx = texture2D(uTex, vUV);
      a = cutAlphaT(tx.a, 0.5 + 0.45 * vFade);
      br = tx.g; leafB = tx.b;
      alb *= (0.7 + 0.42 * tx.r) * (0.86 + 0.28 * vI.r);
    } else { br = 0.5; alb *= 0.95; } // canopy core: same color as the shaded leaf mass (not a black blob)
    alb = clayAlb(alb);
    float vis = mix(visBrush(at.r, br), 1.0, smoothstep(9.0, 16.0, vH));
    float amb;
    if (bark) amb = mix(mix(1.0, 0.7, at.g), 1.0, smoothstep(6.0, 22.0, vH)) * vAO * 0.85;
    else { vis = mix(vis, 1.0, 0.4) * smoothstep(0.5, 0.95, vAO); amb = vAO * mix(0.85, 1.05, br); }
    vec3 c = paint(alb, N, V, vis, amb, bark ? 0.55 : 0.35, bark ? 0.0 : 0.3, br);
    if (!bark) {
      float ndl = dot(N, uSunDir), lit = smoothstep(-0.02, 0.12, ndl + (br - 0.5) * 0.3) * vis;
      // round 3 (reference image): in shade a flat dark teal area (#1a332b … #2c403e); only where the sun hits do individual LEAF STROKES appear
      // (oval leaf marks in the texture's B channel) in bright yellow-lime (#99bd4d … #b9e9b2), strong contrast
      float marks = vKind < 0.25 ? leafB : 0.0;
      vec3 flat_ = vec3(0.022, 0.07, 0.05) * (0.85 + 0.3 * vI.r) * (0.7 + 0.5 * vAO);
      vec3 lime = vec3(0.42, 0.72, 0.14) * uSunCol;
      c = mix(c, flat_ + c * 0.25, 0.7 * (1.0 - uClay));
      c = mix(c, mix(lime * 0.55, lime * 1.05, marks), lit * (0.35 + 0.6 * marks) * (1.0 - uClay));
      float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 4.0);
      c += alb * uSunCol * back * 0.2 * vis;                                                              // back-lit leaves: transmitted light
    } else if (moss > 0.05) c += vec3(0.1, 0.14, 0.03) * uSunCol * moss * smoothstep(0.1, 0.4, dot(N, uSunDir)) * vis * 0.35; // sunlit moss: light lime glow
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), smoothstep(60.0, 140.0, vRootL) * 0.25);  // far: gradually flatter
    gl_FragColor = vec4(applyFogT(c, vWP, vRootL), a);
  }`;
  // leaf cards: hard alpha cut (no alpha-to-coverage: with 2× MSAA the edges become speckled cells like grit) ⇒ separate uA2C = 0
  return mat({ ...U, uTex: { value: tex }, uA2C: { value: 0 } }, vs, fs, { vertexColors: true, side: THREE.DoubleSide });
}
// ---------------- distant tree cards (> 94 m): pre-drawn broadleaf shapes, rotated about the vertical axis toward the camera, flipped left / right by sun side
export function farTreeMaterial(U, tex) {
  const vs = /* glsl */`${COMMON}
  varying vec2 vUV; varying vec3 vWP, vI; varying float vRootL, vFade, vSide, vBack;
  void main() {
    mat4 im = modelMatrix * instanceMatrix;
    vec3 root = im[3].xyz; float dxz = length(root.xz - uCamPos.xz);
    if (dxz < 94.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 toC = normalize(uCamPos.xz - root.xz), right = vec2(toC.y, -toC.x);
    float sx = length(im[0].xyz), sy = length(im[1].xyz);
    float w = 2.0 * 6.0 * sx * 1.05, hgt = 22.0 * sy * 1.02;
    vec3 wp = root + vec3(right.x, 0.0, right.y) * position.x * w + vec3(0.0, position.y * hgt, 0.0);
    int v = int(floor(instanceColor.b)) % 4;
    vSide = dot(right, normalize(uSunDir.xz)) > 0.0 ? 1.0 : -1.0;
    vBack = dot(toC, normalize(uSunDir.xz));
    vUV = vec2((float(v) + (vSide > 0.0 ? uv.x : 1.0 - uv.x)) / 4.0, uv.y);
    vWP = wp; vI = instanceColor; vRootL = length(root - uCamPos); vFade = 1.0 - smoothstep(94.0, 104.0, dxz);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;
  const fs = /* glsl */`${COMMON}${CUT}
  uniform sampler2D uTex;
  varying vec2 vUV; varying vec3 vWP, vI; varying float vRootL, vFade, vSide, vBack;
  void main() {
    vec4 tx = texture2D(uTex, vUV);
    float a = cutAlphaT(tx.a, 0.5 + 0.45 * vFade);
    bool trunk = tx.g > 0.5;
    vec3 alb = clayAlb(trunk ? vec3(0.42, 0.44, 0.37) * 0.6 : vec3(0.14, 0.28, 0.16) * (0.84 + 0.3 * vI.r));
    float lit = (trunk ? 0.3 : tx.r) * smoothstep(-0.7, 0.4, -vBack) ;
    vec3 c = alb * (mix(uGndAmb, uSkyAmb, 0.7) + uSunCol * lit * 0.85);
    c = mix(c, c * vec3(0.8, 1.02, 1.26), 0.55 * (1.0 - lit));
    gl_FragColor = vec4(applyFogT(c, vWP, vRootL), a);
  }`;
  return mat({ ...U, uTex: { value: tex }, uA2C: { value: 0 } }, vs, fs, { side: THREE.DoubleSide });
}

// ---------------- ferns, grass, flowers: two-sided alpha cards, shrinking with distance (no popping)
function smallVegVS(kind, near0, near1) {
  return /* glsl */`${COMMON}${WIND}
  attribute vec2 aMat; attribute float aAO;
  varying vec3 vWP, vN, vI; varying vec2 vUV, vMat; varying float vAO, vFade;
  void main() {
    mat4 im = modelMatrix * instanceMatrix;
    vec3 root = im[3].xyz;
    float d = length(root - uCamPos);
    float fade = 1.0 - smoothstep(${near0.toFixed(1)}, ${near1.toFixed(1)}, d);
    vec4 wp = im * vec4(position * max(fade, 0.0), 1.0);
    vec2 w = wind(root, instanceColor.g);
    wp.xz += w * aMat.y * ${kind === 'grass' ? '0.12' : kind === 'fern' ? '0.07' : '0.06'} * fade;
    vWP = wp.xyz; vN = normalize(mat3(im) * normal); vI = instanceColor; vUV = uv; vMat = aMat; vAO = aAO; vFade = fade;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
}
export function fernMaterial(U, tex) {
  const fs = /* glsl */`${COMMON}${CUT}
  uniform sampler2D uTex;
  varying vec3 vWP, vN, vI; varying vec2 vUV, vMat; varying float vAO, vFade;
  void main() {
    vec4 tx = texture2D(uTex, vUV);
    float a = cutAlpha(tx.a);
    vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPos - vWP);
    vec3 green = vec3(0.14, 0.34, 0.14), dry = vec3(0.62, 0.32, 0.1);
    vec3 alb = mix(green, dry, vI.r) * tx.r * (0.85 + 0.3 * vMat.y);
    alb = clayAlb(alb);
    vec4 at = atlasAt(vWP.xz);
    float vis = visBand(at.r);
    float amb = mix(1.0, 0.6, at.g) * vAO;
    vec3 c = toon(alb, N, V, vis, amb, 0.6, 0.5);
    float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0); // thin back-lit leaves: glowing
    c += alb * uSunCol * back * vis * 0.9;
    gl_FragColor = vec4(applyFog(c, vWP), a);
  }`;
  return mat(U, smallVegVS('fern', 36, 50), fs, { side: THREE.DoubleSide, uniforms: { ...U, uTex: { value: tex } } });
}
export function grassMaterial(U, tex) {
  const fs = /* glsl */`${COMMON}${CUT}
  uniform sampler2D uTex;
  varying vec3 vWP, vN, vI; varying vec2 vUV, vMat; varying float vAO, vFade;
  void main() {
    vec4 tx = texture2D(uTex, vUV);
    float a = cutAlpha(tx.a);
    vec3 V = normalize(uCamPos - vWP);
    vec4 at = atlasAt(vWP.xz);
    float vis = visBand(at.r);
    vec3 base = mix(vec3(0.16, 0.26, 0.09), vec3(0.24, 0.38, 0.1), vI.r);
    vec3 tip = mix(vec3(0.5, 0.66, 0.16), vec3(0.62, 0.7, 0.2), vI.r);
    tip = mix(tip, vec3(0.56, 0.58, 0.22), vI.b * 0.5);
    vec3 alb = mix(base, tip, smoothstep(0.0, 1.0, vUV.y)) * tx.r;
    alb = clayAlb(alb);
    vec3 N = normalize(vec3(0.0, 1.0, 0.0) + (V * 0.35));
    float amb = mix(1.0, 0.62, at.g) * mix(0.55, 1.0, vUV.y);
    vec3 c = toon(alb, N, V, vis, amb, 0.0, 0.6);
    float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0);
    c += alb * uSunCol * back * vis * vUV.y * 0.8;
    gl_FragColor = vec4(applyFog(c, vWP), a);
  }`;
  return mat(U, smallVegVS('grass', 30, 44), fs, { side: THREE.DoubleSide, uniforms: { ...U, uTex: { value: tex } } });
}
export function flowerMaterial(U, tex) {
  const fs = /* glsl */`${COMMON}${CUT}
  uniform sampler2D uTex;
  varying vec3 vWP, vN, vI; varying vec2 vUV, vMat; varying float vAO, vFade;
  void main() {
    vec3 V = normalize(uCamPos - vWP);
    vec3 alb; float a = 1.0;
    if (vMat.x > 7.5) { vec4 tx = texture2D(uTex, vUV); a = cutAlpha(tx.a); alb = mix(vec3(0.95, 0.75, 0.2), vI, tx.r); }
    else alb = vec3(0.22, 0.38, 0.13);
    alb = clayAlb(alb);
    vec4 at = atlasAt(vWP.xz);
    vec3 c = toon(alb, vec3(0.0, 1.0, 0.0), V, visBand(at.r), 0.95, 0.0, 0.5);
    gl_FragColor = vec4(applyFog(c, vWP), a);
  }`;
  return mat(U, smallVegVS('flower', 58, 76), fs, { side: THREE.DoubleSide, uniforms: { ...U, uTex: { value: tex } } });
}

// ---------------- sky: color gradient by sun direction (lighting/sky-sun.md §3), horizon = fog color; hand-painted cumulus:
// crisp cloud edges (narrow threshold), warm bright tops, blue-grey bellies; drifts one texture period per 240 s (seamless at the time wrap)
export function skyMaterial(U) {
  const vs = /* glsl */`varying vec3 vD; void main() { vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
  const fs = /* glsl */`${COMMON}
  varying vec3 vD;
  void main() {
    vec3 v = normalize(vD); float mu = dot(v, uSunDir);
    vec3 zen = mix(vec3(0.16, 0.32, 0.58), vec3(0.45, 0.5, 0.48), smoothstep(-0.2, 1.0, mu));
    vec3 c = mix(hazeC(v), zen, smoothstep(0.02, 0.55, v.y));
    if (v.y > 0.0) {
      vec2 q = v.xz / (v.y + 0.18) * 0.55 + vec2(uTime / 240.0, 0.0);
      float n = texture2D(uNoise, q * 0.5).r * 0.62 + texture2D(uNoise, q * 1.3 + 0.4).r * 0.28 + texture2D(uNoise, q * 4.0).g * 0.1;
      float n2 = texture2D(uNoise, (q + uSunDir.xz * 0.05) * 0.5).r * 0.62 + texture2D(uNoise, (q + uSunDir.xz * 0.05) * 1.3 + 0.4).r * 0.28;
      float cov = smoothstep(0.56, 0.6, n) * smoothstep(0.03, 0.22, v.y);
      vec3 top = vec3(1.25, 1.12, 0.92), belly = vec3(0.52, 0.58, 0.7);
      vec3 cc = mix(belly, top, smoothstep(-0.02, 0.06, n - n2) * 0.7 + 0.3 * smoothstep(0.6, 0.72, n));
      cc += uHazeSun * pow(max(mu, 0.0), 8.0) * 0.8;
      c = mix(c, cc, cov * (1.0 - uClay));
    }
    c += uHazeSun * (0.35 * pow(max(mu, 0.0), 6.0) + 1.2 * pow(max(mu, 0.0), 60.0) + 3.0 * pow(max(mu, 0.0), 700.0));
    c += vec3(3.0, 2.4, 1.5) * smoothstep(0.9993, 0.9997, mu); // sun disc
    gl_FragColor = vec4(mix(c, vec3(0.6), uClay * 0.5), 1.0);
  }`;
  return mat(U, vs, fs, { side: THREE.BackSide, depthWrite: false });
}

// ---------------- sun shafts: additive cards along the sun direction (all cards parallel in world space — round 2 drops the radial blur),
// rotated about their axis toward the camera; only visible when looking toward the sun
export function shaftMaterial(U) {
  const vs = /* glsl */`${COMMON}
  varying vec2 vUV; varying float vI, vSeed, vBaseY; varying vec3 vWP;
  void main() {
    mat4 im = modelMatrix * instanceMatrix;
    vec3 base = im[3].xyz; float len = length(im[1].xyz), wid = length(im[0].xyz);
    vec3 A = uSunDir;
    vec3 P0 = base + A * (uv.y * len);
    vec3 toC = normalize(uCamPos - P0);
    vec3 side = normalize(cross(A, toC));
    vec3 wp = P0 + side * (uv.x - 0.5) * wid;
    vUV = uv; vWP = wp; vBaseY = base.y; vSeed = fract(base.x * 0.137 + base.z * 0.071);
    vI = instanceColor.r;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;
  const fs = /* glsl */`${COMMON}
  varying vec2 vUV; varying float vI, vSeed, vBaseY; varying vec3 vWP;
  void main() {
    vec3 d = vWP - uCamPos; float L = length(d); vec3 v = d / max(L, 1e-3);
    float mu = max(dot(v, uSunDir), 0.0);
    float phase = 0.04 + 0.5 * pow(mu, 3.0) + 1.6 * pow(mu, 12.0);
    float across = 1.0 - abs(vUV.x - 0.5) * 2.0; across = across * across * (3.0 - 2.0 * across);
    float along = smoothstep(0.0, 0.1, vUV.y) * (1.0 - smoothstep(0.55, 1.0, vUV.y));
    float stripes = 0.6 + 0.4 * texture2D(uNoise, vec2(vUV.x * 0.5 + vSeed, vSeed * 3.0)).b;
    float nearF = smoothstep(3.0, 12.0, L) * (1.0 - smoothstep(110.0, 150.0, L));
    float hB = smoothstep(2.5, 6.0, vWP.y - vBaseY); // round 3: shaft cards lie nearly flat near the ground (low sun) ⇒ drop the low part, no bright bar cutting the ground
    float k = across * along * stripes * phase * nearF * vI * hB * (1.0 - uClay);
    gl_FragColor = vec4(uSunCol * vec3(1.0, 1.0, 0.82) * k * 0.3, 1.0);
  }`;
  return mat(U, vs, fs, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
}
