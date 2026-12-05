// Renderer, pixel-budget targets, texel-snapped orthographic camera and the hand-written post chain.
// scenewright-procedural recipes/pixel-diorama-render.md + camera.md §12; post: lighting-post.md §10 (tilt-shift that never blurs
// the play area) and §13 (AO + low mist lit by the light pool, reconstructed from depth).
//
// Chain (all at the internal target size except the last pass):
//   scene (HalfFloat, NEAREST, depth) → atmo: AO + valley mist + sky, alpha = tilt-shift CoC (0 inside the corridor and
//   on every character) → dof: scatter-as-gather blur by that CoC → bloom (2 levels) → comp: exposure, vignette, filmic,
//   grade, gamma, Bayer8 quantise ~28 levels → up: sharp-bilinear upscale with the sub-texel remainder + film grain.
import * as THREE from 'three';
import { G, clamp, lerp, smooth, damp, PI } from './state.js';
import { SH } from './look.js';
import { STREAM, FALLS } from './world.js';

export const R = {
  renderer: null, scene: null, cam: null, canvas: null,
  dw: 2, dh: 2, iw: 2, ih: 2, dpr: 1, maxIH: +G.params.ih || 360, maxPix: 690000, quality: 1,
  viewH: 22, px: 0.04, viewW: 40,
  sub: new THREE.Vector2(), ditherOfs: new THREE.Vector2(),
  fade: 0, exposure: 1.0, rt: {}, mats: {}, fsScene: null, fsCam: null, fsMesh: null,
  NL: 8, lightPos: [], lightCol: [],
  info: { calls: 0, triangles: 0, programs: 0, geometries: 0, textures: 0 },
  corridor: null,                     // { tex, a0, b0, sa, sb } from world.js (distance outside the corridor)
  shadowTick: 0,
};

// Camera state. yaw 45°, pitch 38°, default zoom 1.25 (A/B in round 2: bodies read, texel 3 px at 1080p; pitch 34 framed no better), orthographic; target follows the hero (game.js sets CAM.tx/tz via followHero).
export const CAM = {
  yaw: PI / 4, pitch: (+G.params.pitch || 38) * PI / 180, dist: 70, x: 0, y: 0, z: 0, zoom: +G.params.czoom || 1.25, zoomT: +G.params.czoom || 1.25,
  shakeX: 0, shakeY: 0, trauma: 0, lock: null, override: null, base: 22, aspect: 1.6,
  right: new THREE.Vector3(), up: new THREE.Vector3(), dir: new THREE.Vector3(),
};

const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const GLSL_COMMON = `
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;
function fsMat(frag, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
}

export function initRenderer(canvas) {
  R.canvas = canvas;
  const r = R.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  r.setPixelRatio(1);
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true;
  r.toneMapping = THREE.NoToneMapping;
  r.outputColorSpace = THREE.LinearSRGBColorSpace;     // the post chain encodes gamma itself
  r.setClearColor(new THREE.Color(0.9, 0.62, 0.42), 1);
  r.info.autoReset = false;
  R.scene = new THREE.Scene();
  R.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 260);
  R.scene.add(R.cam);
  for (let i = 0; i < R.NL; i++) { R.lightPos.push(new THREE.Vector3()); R.lightCol.push(new THREE.Vector3()); }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  R.fsScene = new THREE.Scene(); R.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  R.fsMesh = new THREE.Mesh(g, null); R.fsMesh.frustumCulled = false; R.fsScene.add(R.fsMesh);

  const M = R.mats;
  M.atmo = fsMat(`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tCorr;
uniform mat4 uInvVP; uniform vec3 uCamDir; uniform vec2 uPx; uniform float uTime;
uniform vec3 uLightPos[${R.NL}]; uniform vec3 uLightCol[${R.NL}];
uniform vec3 uMistAmb; uniform vec4 uMist; uniform vec3 uAO; uniform vec2 uDither; uniform vec2 uWind;
uniform vec4 uCorr; uniform vec3 uCoc; uniform vec3 uSkyTop; uniform vec3 uSkyHor; uniform float uNoDof;
uniform vec3 uHeroP; uniform vec3 uHeroS; uniform vec3 uOutline; uniform vec4 uFalls; uniform vec3 uDofMask;
uniform sampler2D tHero; uniform sampler2D tHeroD; uniform float uHeroMask;
${GLSL_COMMON}
vec3 wpos(vec2 uv, float d){ vec4 p = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec4 src = texture2D(tColor, vUv);
  vec3 col = src.rgb; float actor = 1.0 - step(0.5, src.a);   // characters write alpha 0
  float d = texture2D(tDepth, vUv).x, coc = 0.0;
  if (d < 0.99999) {
    vec3 P = wpos(vUv, d);
    float dr = texture2D(tDepth, vUv + vec2(uPx.x, 0.0)).x, dl = texture2D(tDepth, vUv - vec2(uPx.x, 0.0)).x;
    float du = texture2D(tDepth, vUv + vec2(0.0, uPx.y)).x, dd = texture2D(tDepth, vUv - vec2(0.0, uPx.y)).x;
    vec3 ddx = abs(dr - d) < abs(d - dl) ? wpos(vUv + vec2(uPx.x, 0.0), dr) - P : P - wpos(vUv - vec2(uPx.x, 0.0), dl);
    vec3 ddy = abs(du - d) < abs(d - dd) ? wpos(vUv + vec2(0.0, uPx.y), du) - P : P - wpos(vUv - vec2(0.0, uPx.y), dd);
    vec3 N = normalize(cross(ddx, ddy)); if (dot(N, uCamDir) > 0.0) N = -N;
    float occ = 0.0, ang = bayer4(gl_FragCoord.xy + uDither) * 6.2831853;
    for (int i = 0; i < 10; i++) {
      float fi = (float(i) + 0.5) / 10.0, a = ang + float(i) * 2.39996;
      vec2 suv = vUv + vec2(cos(a), sin(a)) * uAO.y * sqrt(fi) * uPx;
      vec3 V = wpos(suv, texture2D(tDepth, suv).x) - P;
      float vv = dot(V, V);
      occ += max(0.0, dot(V, N) - 0.035) / (vv + 0.03) * step(vv, uAO.z);
    }
    col *= clamp(1.0 - occ * uAO.x * 0.1, 0.0, 1.0);
    // Low valley mist: thick down in the valley below the slab, a thin drifting veil on the meadow.
    float n = vn(P.xz * 0.12 + uWind) * 0.65 + vn(P.xz * 0.37 - uWind * 1.7) * 0.35;
    float tau = min(uMist.z * exp(-(P.y - uMist.x) / uMist.y), 2.2) * mix(0.55, 1.0, smoothstep(0.3, 0.8, n));
    tau += 0.07 * exp(-(P.y + 0.6) / 0.7) * smoothstep(0.35, 0.75, n);   // thin drifting veil hugging low ground (stream, hollows)
    // (r3b: the round-3 valley haze outside the corridor is removed: it washed the frames out; W-i left subtle)
    float f = 1.0 - exp(-tau);
    vec3 L = uMistAmb; vec3 Pm = P + vec3(0.0, 0.4, 0.0);
    for (int i = 0; i < ${R.NL}; i++) { vec3 dv = uLightPos[i] - Pm; L += uLightCol[i] / (dot(dv, dv) + 2.0); }
    col = mix(col, L * uMist.w, f);
    // Tilt-shift CoC from the distance outside the play corridor (texture in road a,b space), never on characters.
    vec2 ab = vec2(-(P.x + P.z), P.x - P.z) * 0.70710678;
    float ex = texture2D(tCorr, (ab - uCorr.xy) / uCorr.zw).r * 40.0;
    float below = smoothstep(2.5, 9.0, uCoc.z - P.y);
    // Never blur the middle of the screen (where the play happens, whatever the corridor width there, e.g. the bridge):
    // radial mask in screen-height units, so only the far sides and corners soften.
    float scr = length((vUv - 0.5) * vec2(uPx.y / uPx.x * uDofMask.z, 1.0));
    coc = max(smoothstep(uCoc.x, uCoc.y, ex), below) * smoothstep(uDofMask.x, uDofMask.y, scr) * (1.0 - actor);
    // the cascade out of the left cliff is a focal feature drawn as pixel art: tilt-shift only grazes it
    coc *= 1.0 - 0.8 * step(abs(ab.x - uFalls.x), uFalls.y) * step(ab.y, uFalls.z);
    // X-ray: the hero hidden behind something nearer shows as a stippled cloak-red silhouette with a dark rim.
    // Round 3 (L2): with the hero mask (the hero's parts drawn alone into tHero/tHeroD) it is the hero's real
    // silhouette, behind anything nearer, characters included (the boss body, big opaque fx parts): a stippled cloak-red
    // fill and a bright rim, so the hero never disappears behind the Moss Warden.
    float hm = 0.0;   // round 4: the mask silhouette is drawn in the composite pass, after fx bloom (see M.comp)
    if (hm > 0.5) {
      float e = 0.0;
      for (int k = 0; k < 4; k++) {
        vec2 o = k == 0 ? vec2(uPx.x, 0.0) : k == 1 ? vec2(-uPx.x, 0.0) : k == 2 ? vec2(0.0, uPx.y) : vec2(0.0, -uPx.y);
        if (texture2D(tHero, vUv + o).r < 0.5) e = 1.0;
      }
      float chk = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
      col = e > 0.5 ? mix(col, vec3(1.0, 0.93, 0.82), 0.85) : mix(col, vec3(0.9, 0.22, 0.16), 0.45 * chk + 0.25);
      coc = 0.0;
    }
    vec2 hq = (vUv - uHeroP.xy) / uHeroS.xy; float hr = length(hq);
    if (uHeroMask < 0.5 && hr < 1.0 && actor < 0.5 && d < uHeroP.z - uHeroS.z) {
      float chk = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
      col = mix(col, hr > 0.8 ? vec3(0.04, 0.02, 0.04) : vec3(0.9, 0.22, 0.16), hr > 0.8 ? 0.8 : 0.5 * chk + 0.2);
      coc = 0.0;
    }
  } else {
    float t = clamp(vUv.y * 1.2 - 0.1, 0.0, 1.0);
    col = mix(uSkyHor, uSkyTop, t * t);
    coc = 1.0;
  }
  // 1-texel dark outline outside every character (instanced parts write alpha 0): a non-character texel next to a
  // character texel that is nearer to the camera.
  if (actor < 0.5) {
    float ol = 0.0;
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(uPx.x, 0.0) : k == 1 ? vec2(-uPx.x, 0.0) : k == 2 ? vec2(0.0, uPx.y) : vec2(0.0, -uPx.y);
      if (texture2D(tColor, vUv + o).a < 0.5 && texture2D(tDepth, vUv + o).x < d - 0.0006) ol = 1.0;
    }
    if (ol > 0.5) { col = mix(col, uOutline, 0.82); coc = 0.0; }
  }
  gl_FragColor = vec4(col, coc * (1.0 - uNoDof));
}`, {
    tColor: { value: null }, tDepth: { value: null }, tCorr: { value: null }, tHero: { value: null }, tHeroD: { value: null }, uHeroMask: { value: 0 }, uInvVP: { value: new THREE.Matrix4() }, uCamDir: { value: new THREE.Vector3() },
    uPx: { value: new THREE.Vector2() }, uTime: SH.uTime, uLightPos: { value: R.lightPos }, uLightCol: { value: R.lightCol },
    uMistAmb: { value: new THREE.Vector3(1.0, 0.72, 0.5) }, uMist: { value: new THREE.Vector4(-16, 3.6, 1.6, 0.85) },
    uAO: { value: new THREE.Vector3(1.0, 16, 0.8) }, uDither: { value: R.ditherOfs }, uWind: { value: new THREE.Vector2() },
    uCorr: { value: new THREE.Vector4(0, 0, 1, 1) }, uCoc: { value: new THREE.Vector3(4, 14, 0) },
    uHeroP: { value: new THREE.Vector3(-9, -9, 0) }, uHeroS: { value: new THREE.Vector3(0.02, 0.05, 0.003) }, uOutline: { value: new THREE.Vector3(0.03, 0.022, 0.045) },
    uDofMask: { value: new THREE.Vector3(0.62, 1.0, 1.0) }, uFalls: { value: new THREE.Vector4(STREAM.a, STREAM.half + 2.2, FALLS.b1 + 1.0, 30) },   // stream a, half-span, falls b end, water b end
    uSkyTop: { value: new THREE.Vector3(0.16, 0.27, 0.55) }, uSkyHor: { value: new THREE.Vector3(0.9, 0.6, 0.38) }, uNoDof: { value: 0 },
  });

  // Scatter-as-gather tilt-shift: a pixel with CoC 0 (corridor, characters) returns unblurred; a tap counts only when
  // its own blur reaches the centre, so sharp things never halo onto the blurred surroundings.
  M.dof = fsMat(`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform vec2 uPx; uniform float uMaxR;
void main(){
  vec4 c0 = texture2D(tColor, vUv); float cc = c0.a;
  if (cc < 0.02) { gl_FragColor = vec4(c0.rgb, 1.0); return; }
  vec3 col = c0.rgb; float tot = 1.0, rad = 0.75, ang = hashA(gl_FragCoord.xy) * 6.2831853, maxR = cc * uMaxR;
  for (int i = 0; i < 40; i++) {
    ang += 2.39996323;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * uPx * rad;
    vec4 s = texture2D(tColor, tc);
    float m = smoothstep(rad - 0.5, rad + 0.5, s.a * uMaxR);
    col += mix(col / tot, min(s.rgb, vec3(8.0)), m); tot += 1.0;
    rad += 1.35 / rad; if (rad > maxR) break;
  }
  gl_FragColor = vec4(col / tot, 1.0);
}`.replace('void main(){', 'float hashA(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nvoid main(){'),
  { tColor: { value: null }, uPx: { value: new THREE.Vector2() }, uMaxR: { value: 7 } });

  M.bright = fsMat(`
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uPx; uniform vec2 uThr;
void main(){
  vec3 c = texture2D(tColor, vUv + uPx * vec2(-0.5, -0.5)).rgb + texture2D(tColor, vUv + uPx * vec2(0.5, -0.5)).rgb + texture2D(tColor, vUv + uPx * vec2(-0.5, 0.5)).rgb + texture2D(tColor, vUv + uPx * vec2(0.5, 0.5)).rgb;
  c *= 0.25; float l = max(c.r, max(c.g, c.b));
  c *= smoothstep(uThr.x, uThr.x + uThr.y, l);
  gl_FragColor = vec4(min(c, vec3(24.0)), 1.0);
}`, { tColor: { value: null }, uPx: { value: new THREE.Vector2() }, uThr: { value: new THREE.Vector2(1.3, 1.4) } });
  M.blur = fsMat(`
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uDir;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb * 0.227027;
  c += (texture2D(tColor, vUv + uDir * 1.3846).rgb + texture2D(tColor, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture2D(tColor, vUv + uDir * 3.2308).rgb + texture2D(tColor, vUv - uDir * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`, { tColor: { value: null }, uDir: { value: new THREE.Vector2() } });

  M.comp = fsMat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tBloomA; uniform sampler2D tBloomB;
uniform vec4 uGrade; uniform vec3 uBloom; uniform vec3 uCool; uniform vec3 uWarm; uniform vec2 uDither; uniform float uFlash;
uniform sampler2D tDepth; uniform sampler2D tHero; uniform sampler2D tHeroD; uniform float uHeroMask; uniform vec2 uPx;
${GLSL_COMMON}
vec3 filmic(vec3 x){ x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  // hero mask (round 4): no bloom over the hero's own texels (glow and stacked fx washed it out), and the x-ray
  // silhouette is drawn here, after bloom and grading, with a dark rim that reads on warm glow
  float hm = uHeroMask > 0.5 ? texture2D(tHero, vUv).r : 0.0;
  vec3 bl = texture2D(tBloomA, vUv).rgb * uBloom.x + texture2D(tBloomB, vUv).rgb * uBloom.y;
  c += bl * (1.0 - 0.85 * step(0.5, hm));
  c *= uGrade.x;
  vec2 q = (vUv - 0.5) * vec2(1.0, 0.92);
  float vig = smoothstep(0.95, 0.3, length(q) * 1.25);
  c *= mix(1.0 - uGrade.z, 1.0, vig);
  c = filmic(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uGrade.y);
  // Split-tone: cool blue-violet in the shadows, warm in the highlights; mid-tones neutral (lighting-post.md §13).
  c += uCool * (1.0 - smoothstep(0.0, 0.35, l)) + uWarm * smoothstep(0.5, 1.0, l);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c = mix(c, vec3(1.0, 0.95, 0.9), uFlash);
  if (uHeroMask > 0.5) {
    float occ = hm > 0.5 && texture2D(tDepth, vUv).x < texture2D(tHeroD, vUv).x - 0.0005 ? 1.0 : 0.0;
    float e = 0.0;   // rim: a mask texel next to a non-mask texel (one internal texel)
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(uPx.x, 0.0) : k == 1 ? vec2(-uPx.x, 0.0) : k == 2 ? vec2(0.0, uPx.y) : vec2(0.0, -uPx.y);
      if (texture2D(tHero, vUv + o).r < 0.5) e = 1.0;
    }
    float glow = dot(bl, vec3(0.3, 0.5, 0.2));
    if (hm > 0.5 && e > 0.5 && (occ > 0.5 || glow > 0.25)) c = mix(c, vec3(0.05, 0.025, 0.04), 0.9);
    else if (occ > 0.5) { float chk = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0); c = mix(c, chk > 0.5 ? vec3(0.92, 0.28, 0.2) : vec3(0.35, 0.06, 0.06), 0.75); }
  }
  c *= uGrade.w;
  float b = bayer8(gl_FragCoord.xy + uDither);
  c = floor(c * uBloom.z + b) / uBloom.z;
  gl_FragColor = vec4(c, 1.0);
}`, {
    tColor: { value: null }, tBloomA: { value: null }, tBloomB: { value: null },
    uGrade: { value: new THREE.Vector4(1.0, 1.06, 0.32, 1.0) }, uBloom: { value: new THREE.Vector3(0.22, 0.34, 28) },
    uCool: { value: new THREE.Vector3(-0.012, 0.0, 0.03) }, uWarm: { value: new THREE.Vector3(0.025, 0.008, -0.02) },
    uDither: { value: R.ditherOfs }, uFlash: { value: 0 },
    tDepth: { value: null }, tHero: { value: null }, tHeroD: { value: null }, uHeroMask: { value: 0 }, uPx: { value: new THREE.Vector2() },
  });

  M.up = fsMat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor; uniform vec2 uTex; uniform vec2 uOut; uniform vec2 uSub; uniform float uGrain; uniform float uSeed;
${GLSL_COMMON}
void main(){
  vec2 texel = vUv * uTex + uSub, scale = max(uOut / uTex, vec2(1.0));
  vec2 tf = floor(texel), f = texel - tf, region = 0.5 - 0.5 / scale, cen = f - 0.5;
  vec2 off = (cen - clamp(cen, -region, region)) * scale + 0.5;
  vec3 c = texture2D(tColor, (tf + off) / uTex).rgb;
  float g = hash12(gl_FragCoord.xy + uSeed) - 0.5;
  c += g * uGrain * (0.35 + 0.65 * (1.0 - dot(c, vec3(0.333))));
  gl_FragColor = vec4(c, 1.0);
}`, { tColor: { value: null }, uTex: { value: new THREE.Vector2() }, uOut: { value: new THREE.Vector2() }, uSub: { value: R.sub }, uGrain: { value: 0.03 }, uSeed: { value: 0 } });
  M.atmo.uniforms.uNoDof.value = G.flags.nodof ? 1 : 0;
  return R;
}

let _lastSize = '';
export function resizeRenderer(force = false) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const dw = Math.max(8, Math.floor(window.innerWidth * dpr)), dh = Math.max(8, Math.floor(window.innerHeight * dpr));
  const key = `${dw}x${dh}@${R.quality}`;
  if (!force && key === _lastSize) return;            // rebuild targets only when the computed size changes
  _lastSize = key;
  R.dw = dw; R.dh = dh; R.dpr = dpr;
  R.renderer.setSize(dw, dh, false);
  const texel = Math.max(2, Math.sqrt(dw * dh / R.maxPix), Math.min(dw, dh) / R.maxIH);
  let ih = Math.round(dh / texel * R.quality);
  ih = Math.max(ih, Math.min(dh, 240));
  let iw = Math.max(8, Math.round(dw * ih / dh));
  if (iw > 1500) { ih = Math.round(ih * 1500 / iw); iw = 1500; }
  R.iw = iw; R.ih = ih;
  for (const k in R.rt) { R.rt[k].dispose(); if (R.rt[k].depthTexture) R.rt[k].depthTexture.dispose(); }
  const mk = (w, h, type, filter, depth) => {
    const t = new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer: !!depth, stencilBuffer: false, generateMipmaps: false });
    if (depth) { t.depthTexture = new THREE.DepthTexture(w, h); t.depthTexture.type = THREE.UnsignedIntType; }
    return t;
  };
  const HF = THREE.HalfFloatType, NE = THREE.NearestFilter, LI = THREE.LinearFilter;
  R.rt.scene = mk(iw, ih, HF, NE, true);
  R.rt.atmo = mk(iw, ih, HF, NE, false);
  R.rt.dof = mk(iw, ih, HF, LI, false);
  const bw = Math.max(4, iw >> 1), bh = Math.max(4, ih >> 1), cw = Math.max(2, iw >> 2), ch = Math.max(2, ih >> 2);
  R.rt.bA = mk(bw, bh, HF, LI, false); R.rt.bA2 = mk(bw, bh, HF, LI, false);
  R.rt.bB = mk(cw, ch, HF, LI, false); R.rt.bB2 = mk(cw, ch, HF, LI, false);
  R.rt.final = mk(iw, ih, THREE.UnsignedByteType, LI, false);
  R.rt.hero = mk(iw, ih, THREE.UnsignedByteType, NE, true);          // hero-only mask + depth (x-ray silhouette)
  const hud = document.getElementById('hud'); if (hud) { hud.width = dw; hud.height = dh; }
}

// ------------------------------------------------------------------------------------------- camera
const _ct = new THREE.Vector3();
/** Place the orthographic camera: fixed yaw/pitch, view height / zoom, target snapped to whole texels (recipe). */
export function applyCamera() {
  const cam = R.cam;
  if (CAM.override) {                                 // __setCamera (test tools): free pose, no snapping
    const o = CAM.override, aspect = R.dw / R.dh, vh = CAM.base / CAM.zoom;
    cam.left = -vh * aspect / 2; cam.right = vh * aspect / 2; cam.top = vh / 2; cam.bottom = -vh / 2;
    cam.position.set(o.pos[0], o.pos[1], o.pos[2]); cam.up.set(0, 1, 0); cam.lookAt(o.target[0], o.target[1], o.target[2]);
    cam.near = 1; cam.far = 260; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    R.px = vh / R.ih; R.sub.set(0, 0); return;
  }
  const e = CAM.pitch, sy = Math.sin(CAM.yaw), cy = Math.cos(CAM.yaw);
  CAM.dir.set(Math.cos(e) * sy, Math.sin(e), Math.cos(e) * cy); CAM.right.set(cy, 0, -sy); CAM.up.set(-Math.sin(e) * sy, Math.cos(e), -Math.sin(e) * cy);
  const aspect = R.dw / R.dh;
  // Fit: keep about 22 u of view height on landscape, more on narrow phones (camera.md §12 fit-width / fit-tall blend).
  const base = lerp(34, R.viewH, smooth(0.62, 1.2, aspect)), vh = base / CAM.zoom;
  CAM.base = base; CAM.aspect = aspect;
  R.px = vh / R.ih; R.viewW = vh * aspect;
  _ct.set(CAM.x, CAM.y, CAM.z).addScaledVector(CAM.right, CAM.shakeX).addScaledVector(CAM.up, CAM.shakeY);
  const u = _ct.dot(CAM.right), v = _ct.dot(CAM.up), us = Math.round(u / R.px) * R.px, vs = Math.round(v / R.px) * R.px;
  R.sub.set((u - us) / R.px, (v - vs) / R.px);
  R.ditherOfs.set(((Math.round(us / R.px) % 8) + 8) % 8, ((Math.round(vs / R.px) % 8) + 8) % 8);
  _ct.addScaledVector(CAM.right, us - u).addScaledVector(CAM.up, vs - v);
  cam.left = -vh * aspect / 2; cam.right = vh * aspect / 2; cam.top = vh / 2; cam.bottom = -vh / 2; cam.near = 1; cam.far = 260;
  cam.position.copy(_ct).addScaledVector(CAM.dir, CAM.dist); cam.up.set(0, 1, 0); cam.lookAt(_ct);
  cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}

/** Camera shake from trauma² (game-feel §2): add trauma 0.3–0.5 on impacts, decays 1.6/s. Real-time dt. */
export function updateShake(dt) {
  CAM.trauma = Math.max(0, CAM.trauma - dt * 1.6);
  const k = CAM.trauma * CAM.trauma * 0.45, t = G.realTime;
  CAM.shakeX = k * (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.1 + 1.3) * 0.4);
  CAM.shakeY = k * (Math.sin(t * 53.7 + 2.1) * 0.6 + Math.sin(t * 29.9) * 0.4);
}
export function addTrauma(v) { CAM.trauma = Math.min(1, CAM.trauma + v); }

/** Screen position (device px) of a world point, or null if behind. */
const _pv = new THREE.Vector3();
export function worldToScreen(x, y, z, out = {}) {
  _pv.set(x, y, z).project(R.cam);
  out.x = (_pv.x * 0.5 + 0.5) * R.dw; out.y = (1 - (_pv.y * 0.5 + 0.5)) * R.dh; out.ndcX = _pv.x; out.ndcY = _pv.y;
  out.inView = Math.abs(_pv.x) <= 1 && Math.abs(_pv.y) <= 1;
  return out;
}
/** Ray from a screen point (device px) to the horizontal plane y = py. */
const _ro = new THREE.Vector3(), _rd = new THREE.Vector3();
export function screenToGround(sx, sy, py = 0, out = {}) {
  const nx = sx / R.dw * 2 - 1, ny = 1 - sy / R.dh * 2;
  _ro.set(nx, ny, -1).unproject(R.cam); _rd.set(nx, ny, 1).unproject(R.cam).sub(_ro).normalize();
  const t = Math.abs(_rd.y) > 1e-6 ? (py - _ro.y) / _rd.y : 0;
  out.x = _ro.x + _rd.x * t; out.z = _ro.z + _rd.z * t; return out;
}

// ------------------------------------------------------------------------------------------- frame
function fsPass(mat, target) { R.fsMesh.material = mat; R.renderer.setRenderTarget(target); R.renderer.render(R.fsScene, R.fsCam); }

// Sun shadow box fitted to the view (scenewright-lighting shadows.md §8): the ground footprint of the four view corners (at the
// target height −3 / +7 u) in light space, symmetric so fx.js texel snapping still holds, kept at 28 u for the default framing (same texel size and
// penumbrae as round 2), grown in 4 u steps when zoomed out so no view edge is unshadowed.
// look.js fades shadows out over the last 4 % of the box, so a box edge never shows as a line.
let _sun = null;
const _fc = new THREE.Vector3(), _fw = new THREE.Vector3(), _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _ld = new THREE.Vector3();
function fitShadow() {
  if (!_sun) { R.scene.traverse((o) => { if (!_sun && o.isDirectionalLight && o.castShadow) _sun = o; }); if (!_sun) return; }
  const cam = R.cam, sc = _sun.shadow.camera, tgt = _sun.target.position;
  _ld.subVectors(_sun.position, tgt).normalize(); _lx.set(0, 1, 0).cross(_ld).normalize(); _ly.crossVectors(_ld, _lx);
  _fw.set(0, 0, -1).transformDirection(cam.matrixWorld);
  if (Math.abs(_fw.y) < 1e-3) return;
  let need = 0;
  for (const nx of [-1, 1]) for (const ny of [-1, 1]) for (const dy of [-3, 7]) {
    _fc.set(nx, ny, -1).unproject(cam);
    _fc.addScaledVector(_fw, (CAM.y + dy - _fc.y) / _fw.y).sub(tgt);
    need = Math.max(need, Math.abs(_fc.dot(_lx)), Math.abs(_fc.dot(_ly)));
  }
  const half = +G.params.shalf || (need <= 30 ? 28 : Math.ceil((need + 2) / 4) * 4);   // default framing needs ≤ 29 u: keep 28 there; ?shalf= test override
  if (sc.right !== half) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.updateProjectionMatrix(); }
  R.shadowHalf = half;
}

let _heroTagged = 0;
function tagHeroLayer() {
  if (_heroTagged > 0 && R.renderer.info.render.frame % 120 !== 0) return true;   // re-scan now and then (lights, late meshes)
  let n = 0;
  R.scene.traverse((o) => {
    if (o.isLight) o.layers.enable(1);
    else if (o.isMesh && o.name.startsWith('parts:hero.')) { o.layers.enable(1); n++; }
  });
  _heroTagged = n; return n > 0;
}

const _ivp = new THREE.Matrix4(), _cc = new THREE.Color();
let _heroMat = null;
export function renderFrame() {
  const r = R.renderer, M = R.mats, T = R.rt, cam = R.cam;
  r.info.reset();
  fitShadow();
  r.setRenderTarget(T.scene); r.render(R.scene, cam);
  // Hero over the effects (fixer M, round 3): fx sprites and trails are transparent, so they draw after every opaque mesh
  // and washed the hero out inside the golem's slam dust. The hero's part batches (layer 1, also on 0 for the main pass
  // and its shadow) are drawn a second time with the lights only, no clear, no shadow-map update: same depth, so they
  // land on top of the fx. The post pass then outlines and x-rays an unwashed hero (its alpha mask is untouched by fx).
  if (tagHeroLayer()) {
    const ac = r.autoClear, su = r.shadowMap.autoUpdate;
    r.autoClear = false; r.shadowMap.autoUpdate = false; cam.layers.set(1);
    r.render(R.scene, cam);
    cam.layers.set(0); r.autoClear = ac; r.shadowMap.autoUpdate = su;
  }
  // Cost of the scene pass (shadow + scene), read before the post passes reset nothing but add their own draws.
  R.info.calls = r.info.render.calls; R.info.triangles = r.info.render.triangles;
  // hero mask (round 3): the hero's parts alone, flat white on black, with their own depth, for the x-ray silhouette
  let heroMask = 0;
  if (_heroTagged > 0 && T.hero && G.hero && G.phase !== 'dead') {
    if (!_heroMat) _heroMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const ac = r.autoClear, su = r.shadowMap.autoUpdate, ov = R.scene.overrideMaterial, bg = R.scene.background;
    r.getClearColor(_cc); const ca = r.getClearAlpha();
    r.setRenderTarget(T.hero); r.setClearColor(0x000000, 1); r.clear(true, true, false);
    r.autoClear = false; r.shadowMap.autoUpdate = false; R.scene.overrideMaterial = _heroMat; R.scene.background = null; cam.layers.set(1);
    r.render(R.scene, cam);
    cam.layers.set(0); R.scene.overrideMaterial = ov; R.scene.background = bg; r.autoClear = ac; r.shadowMap.autoUpdate = su; r.setClearColor(_cc, ca);
    heroMask = 1;
  }
  R.info.programs = r.info.programs ? r.info.programs.length : 0; R.info.geometries = r.info.memory.geometries; R.info.textures = r.info.memory.textures;
  const px = M.atmo.uniforms.uPx.value.set(1 / R.iw, 1 / R.ih);
  let u = M.atmo.uniforms;
  u.tColor.value = T.scene.texture; u.tDepth.value = T.scene.depthTexture;
  u.tHero.value = heroMask ? T.hero.texture : null; u.tHeroD.value = heroMask ? T.hero.depthTexture : null; u.uHeroMask.value = heroMask;
  _ivp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert(); u.uInvVP.value.copy(_ivp);
  cam.getWorldDirection(u.uCamDir.value);
  u.uAO.value.y = 0.85 / R.px;
  u.uWind.value.set(SH.uTime.value * 0.05, SH.uTime.value * 0.021);
  if (R.corridor) { u.tCorr.value = R.corridor.tex; u.uCorr.value.set(R.corridor.a0, R.corridor.b0, R.corridor.sa, R.corridor.sb); }
  u.uCoc.value.z = G.hero ? G.hero.y : 0;
  if (G.hero && G.phase !== 'dead') {                 // x-ray ellipse around the hero's body (depth is linear: orthographic)
    const h = G.hero; _pv.set(h.x, h.y + 0.85, h.z).project(cam);
    const vh = cam.top - cam.bottom, vw = cam.right - cam.left;
    u.uHeroP.value.set(_pv.x * 0.5 + 0.5, _pv.y * 0.5 + 0.5, _pv.z * 0.5 + 0.5);
    u.uHeroS.value.set(0.42 / vw, (0.95 * Math.cos(CAM.pitch) + 0.2) / vh, 0.9 / (cam.far - cam.near));
  } else u.uHeroP.value.set(-9, -9, 0);
  { const dm = R.dofMask; M.atmo.uniforms.uDofMask.value.set(dm ? dm[0] : 0.62, dm ? dm[1] : 1.0, dm && dm[2] != null ? dm[2] : 1.0); }
  fsPass(M.atmo, T.atmo);
  u = M.dof.uniforms; u.tColor.value = T.atmo.texture; u.uPx.value.copy(px); u.uMaxR.value = Math.max(2, Math.min(R.ih, R.iw * 1.6) * 0.0135) * (R.dofK || 1);
  fsPass(M.dof, T.dof);
  u = M.bright.uniforms; u.tColor.value = T.dof.texture; u.uPx.value.copy(px); fsPass(M.bright, T.bA);
  u = M.blur.uniforms;
  u.tColor.value = T.bA.texture; u.uDir.value.set(1 / T.bA.width, 0); fsPass(M.blur, T.bA2);
  u.tColor.value = T.bA2.texture; u.uDir.value.set(0, 1 / T.bA.height); fsPass(M.blur, T.bA);
  u.tColor.value = T.bA.texture; u.uDir.value.set(1 / T.bB.width, 0); fsPass(M.blur, T.bB2);
  u.tColor.value = T.bB2.texture; u.uDir.value.set(0, 1 / T.bB.height); fsPass(M.blur, T.bB);
  u = M.comp.uniforms; u.tColor.value = T.dof.texture; u.tBloomA.value = T.bA.texture; u.tBloomB.value = T.bB.texture;
  u.tDepth.value = T.scene.depthTexture; u.tHero.value = heroMask ? T.hero.texture : null; u.tHeroD.value = heroMask ? T.hero.depthTexture : null; u.uHeroMask.value = heroMask; u.uPx.value.copy(px);
  u.uGrade.value.x = R.exposure; u.uGrade.value.w = R.fade;
  fsPass(M.comp, T.final);
  u = M.up.uniforms; u.tColor.value = T.final.texture; u.uTex.value.set(R.iw, R.ih); u.uOut.value.set(R.dw, R.dh); u.uSeed.value = (G.realTime * 60 % 1000) * 7.13;
  fsPass(M.up, null);
}

/** Smoothly follow a world point (the hero + look-ahead). dt = real-time dt (camera is not slowed by hit-stop). */
export function followTarget(tx, ty, tz, dt, snap = false) {
  if (CAM.lock) { CAM.x = CAM.lock[0]; CAM.y = CAM.lock[1]; CAM.z = CAM.lock[2]; return; }
  if (snap) { CAM.x = tx; CAM.y = ty; CAM.z = tz; CAM.zoom = CAM.zoomT; return; }
  CAM.x = damp(CAM.x, tx, 5.5, dt); CAM.y = damp(CAM.y, ty, 4, dt); CAM.z = damp(CAM.z, tz, 5.5, dt);
  CAM.zoom = damp(CAM.zoom, CAM.zoomT, 8, dt);
}
export function setZoom(z) { CAM.zoomT = clamp(z, 0.8, 1.6); }
