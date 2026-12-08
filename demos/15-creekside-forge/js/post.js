// Creekside Forge: post chain (owner B5, scenewright-lighting tonemapping-post.md §8–10, procedural recipe heat-haze-distortion).
// scene → 16f HDR target (+ depth) → NaN guard → bloom (Karis-weighted bright pass, 1/4 and 1/8 blurs, high threshold:
// only the forge core, coals and sparks exceed it) → final: heat-haze UV shift (analytic plume heat, depth-tested) → exposure
// (per dusk preset, lights.js) → Khronos PBR Neutral tone mapping → mild contrast grade (presentation only) → sRGB → dither.
// Tone mapping: NEUTRAL. Why: the scene is dark (dusk, interior), and AgX lifts the toe (a 0.02 shadow becomes ~0.19,
// "milky", §8); hero materials must keep their colour under inspect (Neutral is 1:1 up to ~0.8); ACES would shift the dusk
// toward yellow. Neutral adds no contrast, so presentation frames get a mild S-curve after encoding (contrast 0.2);
// clay and ?diag=gray stay ungraded (evaluation).
// ?diag=gray: every material neutral clay, emissive muted, lights/sky/fog to luminance; non-finite pixels drawn magenta;
// __check() counts nonGrayPx (channels differ by > 2 levels) and nanPx on a read-back of the final pass.
// ctx.post = { render(), sceneTarget, warmup() }; render() calls ctx.markSceneRendered() right after the scene pass.
import { NOISE_GLSL } from './look/glsl.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const BRIGHT_FS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uExposure, uThreshold; varying vec2 vUv;
vec3 tap(vec2 uv) {
  vec3 c = texture2D(tSrc, uv).rgb;
  if (!(abs(c.r) < 1e30 && abs(c.g) < 1e30 && abs(c.b) < 1e30)) c = vec3(0.0);     // NaN / Inf guard before bloom
  return min(c, vec3(64.0)) * uExposure;
}
void main() {
  vec3 s = vec3(0.0); float ws = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * uTexel;
    vec3 c = tap(vUv + o);
    float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));                                  // Karis average: no lone-pixel flicker
    s += c * w; ws += w;
  }
  vec3 c = s / ws;
  float m = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * max(m - uThreshold, 0.0) / max(m, 1e-4), 1.0);
}`;
const DOWN_FS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + vec2(-0.5, -0.5) * uTexel).rgb + texture2D(tSrc, vUv + vec2(0.5, -0.5) * uTexel).rgb
         + texture2D(tSrc, vUv + vec2(-0.5, 0.5) * uTexel).rgb + texture2D(tSrc, vUv + vec2(0.5, 0.5) * uTexel).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;
const BLUR_FS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270;
  c += (texture2D(tSrc, vUv + uDir * 1.3846154).rgb + texture2D(tSrc, vUv - uDir * 1.3846154).rgb) * 0.3162162;
  c += (texture2D(tSrc, vUv + uDir * 3.2307692).rgb + texture2D(tSrc, vUv - uDir * 3.2307692).rgb) * 0.0702703;
  gl_FragColor = vec4(c, 1.0);
}`;
// r4 eye adaptation meter: one cell of a 64×36 grid = mean linear luminance of 4×4 taps of the HDR scene (before exposure),
// written as log2 in R (coarse) + G (fine), range −24…+8
const AE_FS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uCell; varying vec2 vUv;
void main() {
  float s = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec3 c = texture2D(tSrc, vUv + (vec2(float(i), float(j)) - 1.5) * 0.25 * uCell).rgb;
    if (!(abs(c.r) < 1e30 && abs(c.g) < 1e30 && abs(c.b) < 1e30)) c = vec3(0.0);
    s += dot(clamp(c, vec3(0.0), vec3(64.0)), vec3(0.2126, 0.7152, 0.0722));
  }
  float e = clamp((log2(max(s / 16.0, 1e-9)) + 24.0) / 32.0, 0.0, 1.0) * 255.0;
  gl_FragColor = vec4(floor(e) / 255.0, fract(e), 0.0, 1.0);
}`;
const FINAL_FS = /* glsl */ `
uniform sampler2D tScene, tDepth, tBloomA, tBloomB;
uniform float uExposure, uBloom, uContrast, uGray, uNanMark, uTime, uNear, uFar, uHazeAmp, uDither, uMeter, uToe;
uniform vec4 uHazeRect;                        // uv rect that can contain haze (x0, y0, x1, y1)
uniform vec4 uPA[2]; uniform vec4 uPB[2];     // plume: (x, y0, z, r), (y1, strength, -, -)
uniform mat4 uInvProj, uCamWorld; uniform vec3 uCamPos;
varying vec2 vUv;
${NOISE_GLSL}
vec3 rayDir(vec2 uv) {
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return normalize((uCamWorld * vec4(normalize(v.xyz / v.w), 0.0)).xyz);
}
float heatAt(vec2 uv, out float tP) {
  vec3 d = rayDir(uv), o = uCamPos;
  float hs = 0.0; tP = 1e4;
  for (int i = 0; i < 2; i++) {
    vec4 A = uPA[i], Bp = uPB[i];
    if (Bp.y <= 0.0) continue;
    vec2 oc = o.xz - A.xz; vec2 dd = d.xz;
    float t = max(-dot(oc, dd) / max(dot(dd, dd), 1e-6), 0.0);   // closest approach to the vertical plume axis
    vec3 p = o + d * t;
    float along = (p.y - A.y) / (Bp.x - A.y);
    if (along < -0.1 || along > 1.25) continue;
    float w = smoothstep(-0.1, 0.1, along) * (1.0 - smoothstep(0.7, 1.25, along));
    float R = A.w * (1.0 + 0.9 * clamp(along, 0.0, 1.0));       // turbulence widens as it rises
    float r = length(p.xz - A.xz);
    float n = tbVnoise3(vec3(p.x * 14.0, (p.y - uTime * 0.9) * 14.0 / (1.0 + along), p.z * 14.0));   // rising cells, growing
    hs += Bp.y * exp(-r * r / (R * R)) * w * (0.3 + 0.7 * n);
    tP = min(tP, t);
  }
  return hs;
}
float viewDist(vec2 uv) {
  float z = texture2D(tDepth, uv).x;
  float vz = (uNear * uFar) / ((uFar - uNear) * z - uFar);
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dv = normalize(v.xyz / v.w);
  return -vz / max(-dv.z, 1e-3);
}
vec3 tbNeutral(vec3 color, float toe) {         // Khronos PBR Neutral (same as three.js NeutralToneMapping)
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  // r3: toe = 1 is Khronos exactly (dusk, the look the judge preferred); at night lights.toe = 0.35 applies only part of the
  // dark offset (Khronos maps a 0.02 grey to 0.0025: the whole night outside the forge pool went black)
  float offset = (x < 0.08 ? x - 6.25 * x * x : 0.04) * toe;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}
vec3 tbSRGB(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
vec3 tbGrade(vec3 c, float k) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float x = clamp(l, 0.0, 1.0);
  float g = x + k * (x * x * (3.0 - 2.0 * x) - x);
  return clamp(c * (l > 1e-4 ? g / l : 1.0), 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  if (uHazeAmp > 0.0 && uv.x > uHazeRect.x && uv.y > uHazeRect.y && uv.x < uHazeRect.z && uv.y < uHazeRect.w) {
    float tP, t1, t2, t3, t4;
    float h0 = heatAt(uv, tP);
    if (h0 > 1e-3) {
      const float e = 0.002;
      vec2 g = vec2(heatAt(uv + vec2(e, 0.0), t1) - heatAt(uv - vec2(e, 0.0), t2), heatAt(uv + vec2(0.0, e), t3) - heatAt(uv - vec2(0.0, e), t4));
      float behind = clamp(1.0 - tP / max(viewDist(uv), 1e-3), 0.0, 1.0);   // surfaces in front of the plume never move
      uv = clamp(uv + uHazeAmp * behind * g, vec2(0.001), vec2(0.999));
    }
  }
  vec4 raw = texture2D(tScene, uv);
  bool bad = !(abs(raw.r) < 1e30 && abs(raw.g) < 1e30 && abs(raw.b) < 1e30);
  vec3 c = bad ? vec3(0.0) : min(raw.rgb, vec3(64.0));
  c *= uExposure;
  if (uMeter > 0.5) {
    // metering read-back (check only): log2 luminance of the exposed HDR pixel in R (coarse) + G (fine), sky mask in B
    // (the dome writes no depth: cleared depth = sky)
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float e = clamp((log2(max(l, 1e-7)) + 16.0) / 24.0, 0.0, 1.0) * 255.0;
    gl_FragColor = vec4(floor(e) / 255.0, fract(e), texture2D(tDepth, vUv).x >= 0.999999 ? 1.0 : 0.0, 1.0);
    return;
  }
  if (uBloom > 0.0) c += uBloom * (texture2D(tBloomA, vUv).rgb + texture2D(tBloomB, vUv).rgb);
  c = max(c, vec3(0.0));
  // Neutral everywhere; above ~0.8–2.5× white (only fire, coals, sparks, glints) blend toward a per-channel shoulder so
  // overdriven fire clips through orange and yellow like a camera, not through Neutral's pink (hue-preserving desaturation)
  float pk = max(c.r, max(c.g, c.b));
  // r2: shoulder from 0.8 (was 1.5–6 at 85 %): Neutral's desaturation of saturated orange (1–3× white) added blue, the coals
  // read pink-white; the per-channel shoulder takes over fully by 2.5× white
  // per-channel shoulder = Neutral's own compression curve applied to each channel (continuous with Neutral, no desaturation)
  vec3 pc = mix(c, 1.0 - 0.0576 / max(c - 0.52, vec3(0.24)), vec3(greaterThan(c, vec3(0.76))));
  c = mix(tbNeutral(c, uToe), pc, smoothstep(0.8, 2.5, pk));
  c = tbSRGB(c);
  if (uContrast > 0.0) c = tbGrade(c, uContrast);
  float n = tbIgn(gl_FragCoord.xy) + tbIgn(gl_FragCoord.xy + 37.0) - 1.0;   // triangular dither ±1/255, same on every channel
  c += n * uDither / 255.0;
  if (bad && (uGray > 0.5 || uNanMark > 0.5)) c = vec3(1.0, 0.0, 1.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export function create(ctx) {
  const { THREE, renderer, scene, camera, lib } = ctx;
  const gray = ctx.diag === 'gray';
  const evaluation = gray || ctx.clay;
  const Lmod = () => ctx.modules.lights;
  const Fmod = () => ctx.modules.forge;

  const depthTex = new THREE.DepthTexture(1, 1); depthTex.type = THREE.UnsignedIntType;
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: ctx.quality.msaa || 0, depthTexture: depthTex, depthBuffer: true });
  sceneTarget.texture.name = 'sceneHDR';
  const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const b2 = half(), b4a = half(), b4b = half(), b8a = half(), b8b = half();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const sm = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const brightM = sm(BRIGHT_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uExposure: { value: 1 }, uThreshold: { value: 4 } });   // r2: 6 → 4, the hot coals bloom
  const downM = sm(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const blurM = sm(BLUR_FS, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
  const FU = {
    tScene: { value: sceneTarget.texture }, tDepth: { value: depthTex }, tBloomA: { value: b4a.texture }, tBloomB: { value: b8a.texture },
    uExposure: { value: 1 }, uBloom: { value: gray ? 0 : 0.07 }, uContrast: { value: evaluation ? 0 : 0.2 }, uGray: { value: gray ? 1 : 0 },
    uNanMark: { value: 0 }, uTime: { value: 0 }, uNear: { value: camera.near }, uFar: { value: camera.far }, uHazeAmp: { value: 0 },
    uDither: { value: gray ? 0 : 1 }, uMeter: { value: 0 }, uToe: { value: 1 }, uHazeRect: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPA: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uPB: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
  };
  const finalM = sm(FINAL_FS, FU);
  const aeM = sm(AE_FS, { tSrc: { value: null }, uCell: { value: new THREE.Vector2(1 / 64, 1 / 36) } });
  for (const [n, m] of [['postBright', brightM], ['postDown', downM], ['postBlur', blurM], ['postFinal', finalM], ['postAEMeter', aeM]]) ctx.materials.register(n, m, ['post']);

  // ---- r4 eye adaptation: meter what the camera sees (lights.js turns it into exposure) ----------------------------------
  const AE_W = 64, AE_H = 36;
  const aeRT = new THREE.WebGLRenderTarget(AE_W, AE_H, { type: THREE.UnsignedByteType, depthBuffer: false });
  const calibRT = new THREE.WebGLRenderTarget(160, 90, { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const calibCam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 1000);
  const aeBuf = new Uint8Array(AE_W * AE_H * 4);
  const aeW = new Float32Array(AE_W * AE_H);          // centre weights: 1 in the middle, 0.3 at the corners
  for (let y = 0; y < AE_H; y++) for (let x = 0; x < AE_W; x++) {
    const u = (x + 0.5) / AE_W * 2 - 1, v = (y + 0.5) / AE_H * 2 - 1;
    aeW[y * AE_W + x] = 0.3 + 0.7 * Math.exp(-(u * u + v * v) / 0.6);
  }
  const aeIdx = new Uint16Array(AE_W * AE_H), aeLog = new Float32Array(AE_W * AE_H);
  /** centre-weighted log2 average of the metered grid: highlights capped at the weighted median + 3 stops (coals, glints),
   *  averaged over the 35–95 % band of the weight: the brightest 5 % (forge core, glints) never count, and the dark third of
   *  the field does not pull exposure up: the eye adapts to the lit part of what it sees (units-exposure.md §6 meters a
   *  40–60 % band). Run 1 with a 4–95 % band metered "standing at the forge, looking out" 0.6 stops darker than the hero view. */
  function aeAverage(buf) {
    const n = AE_W * AE_H;
    for (let i = 0; i < n; i++) { aeLog[i] = ((buf[i * 4] + buf[i * 4 + 1] / 255) / 255) * 32 - 24; aeIdx[i] = i; }
    const idx = Array.from(aeIdx).sort((a, b) => aeLog[a] - aeLog[b]);
    let tot = 0; for (let i = 0; i < n; i++) tot += aeW[i];
    let c = 0, med = null;
    for (const i of idx) { c += aeW[i]; if (med == null && c >= tot * 0.5) { med = aeLog[i]; break; } }
    const lo = tot * 0.35, hi = tot * 0.95;
    let s = 0, ws = 0; c = 0;
    for (const i of idx) {
      const a = c, b = c + aeW[i]; c = b;
      const w = Math.max(0, Math.min(b, hi) - Math.max(a, lo));
      if (w > 0) { s += Math.min(aeLog[i], med + 3) * w; ws += w; }
    }
    return ws > 0 ? s / ws : med;
  }
  // asynchronous read-back without a stall: own pixel-pack buffer + fence, polled at the start of the next frames. (three's
  // readRenderTargetPixelsAsync in r170 left PIXEL_PACK_BUFFER bound: every later synchronous readPixels failed silently.)
  const gl = renderer.getContext();
  const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  let aePbo = null, aeFence = null;
  const aeAsyncBuf = new Uint8Array(AE_W * AE_H * 4);
  function aePoll() {
    if (!aeFence) return;
    const st = gl.clientWaitSync(aeFence, 0, 0);
    if (st === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(aeFence); aeFence = null; aePending = false;
    if (st === gl.WAIT_FAILED) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, aePbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, aeAsyncBuf);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    Lmod()?.aeMeter?.(aeAverage(aeAsyncBuf));
  }
  function aeMeterFrom(tex, sync) {
    aeM.uniforms.tSrc.value = tex;
    pass(aeM, aeRT);
    if (sync || !isGL2) {
      if (aeFence) { gl.deleteSync(aeFence); aeFence = null; aePending = false; }   // a stale read of the previous view
      renderer.readRenderTargetPixels(aeRT, 0, 0, AE_W, AE_H, aeBuf);
      renderer.setRenderTarget(null);
      return aeAverage(aeBuf);
    }
    if (!aePbo) { aePbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, aePbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, aeAsyncBuf.byteLength, gl.STREAM_READ); }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, aePbo);
    gl.readPixels(0, 0, AE_W, AE_H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    aeFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    aePending = true;
    renderer.setRenderTarget(null);
    return null;
  }
  /** render the scene off-screen from a pose into the small calibration target and meter it (log2 average) */
  function aeMeterPose(pose) {
    calibCam.fov = pose.fov || 40; calibCam.aspect = camera.aspect; calibCam.near = camera.near; calibCam.far = camera.far;
    calibCam.layers.mask = camera.layers.mask;
    calibCam.position.set(...pose.pos); calibCam.lookAt(...pose.target); calibCam.updateProjectionMatrix(); calibCam.updateMatrixWorld();
    renderer.setRenderTarget(calibRT);
    renderer.render(scene, calibCam);
    return aeMeterFrom(calibRT.texture, true);
  }
  let aePending = false, aeFrame = -1e9, aeT = -1e9, aeStats = { metered: 0, calibrated: 0 };

  const HAZE_AMP = 0.012;                       // uv shift per unit heat difference: ~2–4 px at 1080p at full heat
  const size = new THREE.Vector2();
  let W = 0, H = 0;
  function ensureSize() {
    renderer.getDrawingBufferSize(size);
    if (size.x === W && size.y === H) return;
    W = size.x; H = size.y;
    sceneTarget.setSize(W, H);
    const s2 = [Math.max(1, W >> 1), Math.max(1, H >> 1)], s4 = [Math.max(1, W >> 2), Math.max(1, H >> 2)], s8 = [Math.max(1, W >> 3), Math.max(1, H >> 3)];
    b2.setSize(...s2); b4a.setSize(...s4); b4b.setSize(...s4); b8a.setSize(...s8); b8b.setSize(...s8);
  }
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };

  // ---- ?diag=gray: neutral materials, muted emissive, gray lights (sky and fog are made gray by sky.js / lights.js) -------
  let grayDone = false, grayStats = { replaced: 0, keptCustom: [] };
  function applyGray() {
    if (grayDone || !gray) return; grayDone = true;
    lib.lightingRig.applyClay(THREE, scene, { albedo: 0.45, roughness: 0.7 });
    const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    const cache = new Map();
    scene.traverse((o) => {
      if (!o.material) return;
      const mats0 = [].concat(o.material);
      // per-instance tint (not for keepInClay materials: their owner handles ?diag=gray, like forge.js and sky.js do)
      if (o.instanceColor && !mats0.some((m) => m?.userData?.keepInClay)) { o.userData.grayInstanceColor = o.instanceColor; o.instanceColor = null; }
      const fix = (m) => {
        if (!m) return m;
        if (cache.has(m)) return cache.get(m);
        let out = m;
        const own = /^(forge|sky|quench|post)/i.test(m.userData.registeredAs || m.name || '');
        if (m.userData.keepInClay || m.isShaderMaterial) { if (!own) grayStats.keptCustom.push(`${m.userData.registeredAs || m.name || m.type} (mesh ${o.name || o.parent?.name || '?'}${m.colorWrite === false ? ', colorWrite off' : ''})`); }
        else if (m.isMeshBasicMaterial || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial) {
          out = m.clone(); out.map = null; out.vertexColors = false;
          out.color.setScalar(lum(m.color) * (m.map ? 0.5 : 1)); grayStats.replaced++;
        } else if (m.emissive) {
          if (m.name === 'clay') { out = m; } else { out = m.clone(); out.color?.setScalar(0.45); out.map = null; }
          out.vertexColors = false;
          if (out.emissive) { const l = lum(out.emissive) * (out.emissiveIntensity ?? 1); out.emissive.setScalar(Math.min(l, 1) * 0.05); out.emissiveMap = null; out.emissiveIntensity = 1; }
          if (out.sheenColor) out.sheenColor.setScalar(lum(out.sheenColor)); if (out.attenuationColor) out.attenuationColor.setScalar(1);
          if (out.specularColor) out.specularColor.setScalar(1);
          grayStats.replaced++;
        }
        cache.set(m, out);
        return out;
      };
      o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
    });
    grayLights();
  }
  function grayLights() {
    if (!gray) return;
    scene.traverse((o) => {
      if (!o.isLight) return;
      const l = o.color.r * 0.2126 + o.color.g * 0.7152 + o.color.b * 0.0722; o.color.setScalar(l);
      if (o.groundColor) { const lg = o.groundColor.r * 0.2126 + o.groundColor.g * 0.7152 + o.groundColor.b * 0.0722; o.groundColor.setScalar(lg); }
    });
  }

  // ---- haze uniforms from the forge's plumes --------------------------------------------------------------------------
  const pv = new THREE.Vector3();
  function hazeUniforms(t) {
    const F = Fmod();
    const strength = F ? F.hazeStrength : 0;
    FU.uHazeAmp.value = gray ? 0 : HAZE_AMP * strength;
    FU.uTime.value = t;
    if (!F || strength <= 0) return;
    const r = { x0: 1, y0: 1, x1: 0, y1: 0 };
    F.plumes.forEach((pl, i) => {
      FU.uPA.value[i].set(pl.x, pl.y0, pl.z, pl.r);
      FU.uPB.value[i].set(pl.y1, strength, 0, 0);
      for (const y of [pl.y0, pl.y1 + 0.3]) for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        pv.set(pl.x + dx * pl.r * 2.2, y, pl.z + dz * pl.r * 2.2).project(camera);
        if (pv.z > 1) { r.x0 = 0; r.y0 = 0; r.x1 = 1; r.y1 = 1; continue; }
        const u = (pv.x + 1) / 2, v = (pv.y + 1) / 2;
        r.x0 = Math.min(r.x0, u); r.y0 = Math.min(r.y0, v); r.x1 = Math.max(r.x1, u); r.y1 = Math.max(r.y1, v);
      }
    });
    FU.uHazeRect.value.set(r.x0 - 0.02, r.y0 - 0.02, r.x1 + 0.02, r.y1 + 0.02);
  }

  let frameN = 0, frameMeter = 0;
  function render() {
    ensureSize();
    if (gray && (frameN++ % 60 === 0)) grayLights();
    aePoll();
    const L = Lmod();
    const exposure = L ? L.exposure : 1;
    // r4: anchor of the eye adaptation: meter the default hero view off-screen when dusk / rain / forge changed
    if (L?.aeNeedsCalib?.() && ctx.layout?.views?.hero) {
      try { L.aeCalib(aeMeterPose(ctx.layout.views.hero)); aeStats.calibrated++; } catch (e) { ctx.logError('post aeCalib', e); L.aeCalib(NaN); }
    }
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    ctx.markSceneRendered();
    // r4: meter what the camera sees every ~5 frames (or 0.25 s on slow machines); synchronous when lights wants a snap
    const nowMs = performance.now();
    if (L?.aeWantsMeter?.() && (!aePending || L.aeWantsSync()) && (frameMeter - aeFrame >= 5 || nowMs - aeT >= 250 || L.aeWantsSync())) {
      aeFrame = frameMeter; aeT = nowMs;
      try { const v = aeMeterFrom(sceneTarget.texture, L.aeWantsSync()); if (v != null) L.aeMeter(v); aeStats.metered++; } catch (e) { ctx.logError('post aeMeter', e); }
    }
    frameMeter++;
    camera.updateMatrixWorld();
    FU.uInvProj.value.copy(camera.projectionMatrixInverse); FU.uCamWorld.value.copy(camera.matrixWorld); FU.uCamPos.value.copy(camera.position);
    camera.getWorldPosition(FU.uCamPos.value);
    FU.uNear.value = camera.near; FU.uFar.value = camera.far;
    FU.uExposure.value = exposure;
    FU.uToe.value = L && Number.isFinite(L.toe) ? L.toe : 1;
    hazeUniforms(ctx.time.t);
    if (FU.uBloom.value > 0) {
      brightM.uniforms.tSrc.value = sceneTarget.texture; brightM.uniforms.uTexel.value.set(1 / W, 1 / H); brightM.uniforms.uExposure.value = exposure;
      pass(brightM, b2);
      downM.uniforms.tSrc.value = b2.texture; downM.uniforms.uTexel.value.set(1 / b2.width, 1 / b2.height); pass(downM, b4a);
      blurM.uniforms.tSrc.value = b4a.texture; blurM.uniforms.uDir.value.set(1 / b4a.width, 0); pass(blurM, b4b);
      blurM.uniforms.tSrc.value = b4b.texture; blurM.uniforms.uDir.value.set(0, 1 / b4a.height); pass(blurM, b4a);
      downM.uniforms.tSrc.value = b4a.texture; downM.uniforms.uTexel.value.set(1 / b4a.width, 1 / b4a.height); pass(downM, b8a);
      blurM.uniforms.tSrc.value = b8a.texture; blurM.uniforms.uDir.value.set(1 / b8a.width, 0); pass(blurM, b8b);
      blurM.uniforms.tSrc.value = b8b.texture; blurM.uniforms.uDir.value.set(0, 1 / b8a.height); pass(blurM, b8a);
    }
    pass(finalM, null);
  }

  // ---- check: read back the final pass (RGBA8), count non-gray and non-finite pixels, meter the frame ----------------------
  let readRT = null;
  function readFinal(meterMode = false) {
    ensureSize();
    if (!readRT || readRT.width !== W || readRT.height !== H) { readRT?.dispose(); readRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, depthBuffer: false }); }
    FU.uNanMark.value = 1; FU.uMeter.value = meterMode ? 1 : 0;
    pass(finalM, readRT);
    FU.uNanMark.value = 0; FU.uMeter.value = 0;
    const buf = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(readRT, 0, 0, W, H, buf);
    renderer.setRenderTarget(null);
    return buf;
  }
  function meter() {
    const buf = readFinal();
    let nonGray = 0, nan = 0, grayMax = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i], g = buf[i + 1], b = buf[i + 2];
      if (r === 255 && g === 0 && b === 255) { nan++; continue; }
      const s = Math.max(r, g, b) - Math.min(r, g, b);
      if (s > grayMax) grayMax = s;
      if (s > 2) nonGray++;
    }
    // flip rows (GL is bottom-up) so regions measured from the top match screenRect
    const flipped = new Uint8ClampedArray(buf.length), row = W * 4;
    for (let y = 0; y < H; y++) flipped.set(buf.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    const LU = lib.lightUnits;
    const regions = { frame: LU.regionStats(flipped, W, H), sky: LU.regionStats(flipped, W, H, { x: 0, y: 0, w: 1, h: 0.12 }) };
    const F = Fmod();
    if (F?.group) {
      const rect = lib.lightingRig.screenRect(THREE, F.group, camera);
      if (rect.w > 0.01 && rect.h > 0.01) regions.forge = LU.regionStats(flipped, W, H, rect);
    }
    const r3 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v]));
    return { nonGray, nan, grayMax, regions: Object.fromEntries(Object.entries(regions).map(([k, v]) => [k, r3(v)])) };
  }

  // r3: is the glowing bed actually seen (not only inside the frame)? Rays from the camera to five points on the bed top;
  // opaque meshes in between (walls, the door, the hood) hide it. skyBelowForgeCore is n/a when it is hidden (door, trough).
  const ray = new THREE.Raycaster();
  let occluders = null;                       // opaque meshes, collected once per check()
  function collectOccluders() {
    const F = Fmod(), skip = new Set();
    F?.group?.traverse((o) => { if (/^(coalBed|forgeCore)$/.test(o.name)) skip.add(o); });
    const opaque = (o) => {
      if (!o.isMesh || !o.visible || skip.has(o) || o.userData.followsCamera) return false;
      const m = [].concat(o.material);
      return !m.some((x) => !x || x.transparent || x.colorWrite === false || (x.isShaderMaterial && x.depthWrite === false));
    };
    occluders = []; scene.traverseVisible((o) => { if (opaque(o)) occluders.push(o); });
  }
  const camW = new THREE.Vector3(), dirV = new THREE.Vector3(), tgtV = new THREE.Vector3();
  /** pixel of world point p if it is in the frame and nothing opaque stands between it and the camera (margin m metres) */
  function seenPx(p, m = 0.05) {
    tgtV.set(p[0], p[1], p[2]);
    const ndc = tgtV.clone().project(camera);
    if (ndc.z > 1 || Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98) return null;
    camera.getWorldPosition(camW);
    dirV.subVectors(tgtV, camW); const dist = dirV.length(); dirV.normalize();
    ray.set(camW, dirV); ray.near = 0; ray.far = Math.max(0, dist - m);
    if (!occluders) collectOccluders();
    if (ray.intersectObjects(occluders, false).length) return null;
    return [Math.floor((ndc.x + 1) / 2 * W), Math.floor((ndc.y + 1) / 2 * H)];
  }
  function coreVisible(b) {
    for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) if (seenPx([b.x + dx * b.r, b.y1 - 0.02, b.z + dz * b.r], 0.04)) return true;
    return false;
  }
  /** run fn with the forge's lights at 0 (same frame, same time), then restore and re-render */
  function withForgeDark(fn) {
    const F = Fmod();
    const lights = F?.group ? F.group.children.filter((o) => o.isLight) : [];
    const keep = lights.map((l) => l.intensity); lights.forEach((l) => { l.intensity = 0; });
    let r;
    try { render(); r = fn(); } finally { lights.forEach((l, i) => { l.intensity = keep[i]; }); render(); }
    return r;
  }

  // r3: warmLeakOutside: mean R − B (8-bit, final image) of ground windows in a strip beside the closed walls (0.35 m out from
  // the side and back walls), forge on minus forge lights off in the same frame. Light through the walls shows up here.
  function warmLeak() {
    const F = Fmod(), S = ctx.layout?.shed;
    if (!F?.spot || !S || ctx.env.forge < 0.5) return null;
    const I = S.inner, TH = ctx.layout.terrain?.height, gy = (x, z) => (TH ? TH(x, z) : S.floorY - 0.1) + 0.02;
    const pts = [];
    for (const z of [-1.4, -0.7, 0, 0.7, 1.4]) { pts.push([I.x0 - 0.4, gy(I.x0 - 0.4, z), z]); pts.push([I.x1 + 0.4, gy(I.x1 + 0.4, z), z]); }
    for (const x of [-1.6, -0.6, 0.6, 1.6]) pts.push([x, gy(x, I.z0 - 0.4), I.z0 - 0.4]);
    const px = pts.map((p) => seenPx(p)).filter(Boolean);
    if (!px.length) return { n: 0 };
    const rb = (buf) => { let s = 0, n = 0; for (const [cx, cy] of px) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue; const i = (y * W + x) * 4; s += buf[i] - buf[i + 2]; n++; } return s / Math.max(n, 1); };
    render(); const on = rb(readFinal());
    const off = withForgeDark(() => rb(readFinal()));
    return { n: px.length, on: +on.toFixed(2), off: +off.toFixed(2), diff: +(on - off).toFixed(2) };
  }

  // ---- HDR metering on pixels (r2): sky pixels vs forge core pixels, apron near / far edge --------------------------------
  // Values are exposed scene luminance before tone mapping (1 = white), decoded from the meter pass.
  function meterHDR() {
    const buf = readFinal(true);
    const lumAt = (i) => Math.pow(2, ((buf[i] + buf[i + 1] / 255) / 255) * 24 - 16);
    const pct = (arr, p) => { if (!arr.length) return null; arr.sort((a, b) => a - b); return arr[Math.min(arr.length - 1, Math.floor(p * arr.length))]; };
    const sky = [];
    for (let i = 0; i < buf.length; i += 4) if (buf[i + 2] > 127) sky.push(lumAt(i));
    const out = { skyPx: sky.length, skyMean: sky.length ? sky.reduce((a, b) => a + b, 0) / sky.length : null, skyP99: pct(sky, 0.99) };
    // forge core: the brightest pixels inside the screen rect of the glowing bed (core dome + coal lumps)
    const F = Fmod();
    const v = new THREE.Vector3();
    const toPx = (p) => { v.set(p[0], p[1], p[2]).project(camera); if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null; return [Math.floor((v.x + 1) / 2 * W), Math.floor((v.y + 1) / 2 * H)]; };
    if (F?.bed && ctx.env.forge > 0.05) {
      const b = F.bed, xs = [], ys = [];
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) for (const y of [b.y0, b.y1]) { const q = toPx([b.x + dx * b.r, y, b.z + dz * b.r]); if (q) { xs.push(q[0]); ys.push(q[1]); } }
      out.coreVisible = coreVisible(b);
      if (xs.length === 8 && out.coreVisible) {
        const core = [];
        for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(H - 1, Math.max(...ys)); y++) for (let x = Math.max(0, Math.min(...xs)); x <= Math.min(W - 1, Math.max(...xs)); x++) core.push(lumAt((y * W + x) * 4));
        out.corePx = core.length; out.coreP98 = pct(core, 0.98); out.coreMax = core.length ? core[core.length - 1] : null;
      }
    }
    // r3 apron profile: 5 × 5 px medians at ground points on the key's axis, from the open front outward (F.apronProfile, metres
    // past the front wall). near = the brightest of the first three in view (skips a sample that lands in the floor edge's
    // shadow or on a dark puddle), far = the median of the last three. Wet ground also mirrors the sky, so this is the honest
    // on-screen falloff, not the light alone (that is apronMath).
    if (F?.apronProfile && ctx.env.forge > 0.5) {
      const pxs = F.apronProfile.map((pt) => seenPx(pt, 0.08));
      const win = (b, q) => { if (!q) return null; const a = []; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = q[0] + dx, y = q[1] + dy; if (x >= 0 && y >= 0 && x < W && y < H) a.push(Math.pow(2, ((b[(y * W + x) * 4] + b[(y * W + x) * 4 + 1] / 255) / 255) * 24 - 16)); } return pct(a, 0.5); };
      const on = pxs.map((q) => win(buf, q));
      const off = withForgeDark(() => { const b = readFinal(true); return pxs.map((q) => win(b, q)); });
      const prof = F.apronProfile.map((pt, i) => ({ z: +pt[2].toFixed(2), on: on[i], spill: on[i] == null ? null : Math.max(0, on[i] - off[i]) }));
      out.apronProfile = prof.map((q) => [q.z, q.on == null ? null : +q.on.toPrecision(3), q.spill == null ? null : +q.spill.toPrecision(3)]);
      const seen = prof.filter((q) => q.on != null);
      if (seen.length >= 6) {
        const near = (k) => Math.max(...seen.slice(0, 3).map((q) => q[k])), far = (k) => seen.slice(-3).map((q) => q[k]).sort((a, b) => a - b)[1];
        out.apronNear = near('on'); out.apronFar = far('on');                    // total on screen (sky, fog, reflections included)
        out.spillNear = near('spill'); out.spillFar = far('spill');             // the forge's own contribution (on − lights off)
      }
    }
    return out;
  }

  const api = {
    sceneTarget,
    render,
    get hazeUniform() { return FU.uHazeAmp.value; },
    // First-load shader compile without freezing the tab: one renderer.compile() plus the first frame of the whole
    // scene held the main thread for seconds. The drawables are compiled in small groups (only that group visible; lights stay visible, so
    // the program keys are the real ones) with compileAsync (KHR_parallel_shader_compile where the GPU has it), and the
    // page paints between groups. onProgress(0..1) moves the loading bar.
    async warmup(onProgress) {
      applyGray();
      ensureSize();
      const drawables = [];
      scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) drawables.push(o); });
      for (const o of drawables) o.visible = false;
      const GROUP = 10;
      try {
        for (let i = 0; i < drawables.length; i += GROUP) {
          const group = drawables.slice(i, i + GROUP);
          for (const o of group) o.visible = true;
          renderer.setRenderTarget(sceneTarget);   // program keys include the target's colour space: compile() reads it now
          const pending = renderer.compileAsync(scene, camera);
          renderer.setRenderTarget(null);
          await pending;
          // Without the parallel-compile extension the driver compiles and links only at the first draw, so one draw
          // of this group (into the scene target, shadow maps included) takes that cost here, a group at a time.
          renderer.setRenderTarget(sceneTarget);
          renderer.render(scene, camera);
          renderer.setRenderTarget(null);
          for (const o of group) o.visible = false;
          if (onProgress) await onProgress(Math.min(1, (i + GROUP) / drawables.length));
        }
      } finally {
        for (const o of drawables) o.visible = true;
      }
      for (const m of [brightM, downM, blurM, finalM, aeM]) { quad.material = m; renderer.compile(quadScene, quadCam); }
    },
  };
  ctx.post = api;
  ctx.events.on('clay', () => { /* clay switches to evaluation: no grade */ FU.uContrast.value = 0; });

  return {
    ...api,
    get hazeUniform() { return FU.uHazeAmp.value; },
    update() {},
    check() {
      const L = Lmod(), F = Fmod();
      let m = null;
      try { m = meter(); } catch (e) { ctx.logError('post meter', e); }
      const inv = [];
      if (m) {
        inv.push({ name: 'nanPx', ok: m.nan === 0, value: m.nan });
        if (gray) inv.push({ name: 'nonGrayPx', ok: m.nonGray === 0, value: m.nonGray });
      }
      occluders = null;
      let hm = null;
      try { hm = meterHDR(); } catch (e) { ctx.logError('post meterHDR', e); }
      if (hm) {
        // skyBelowForgeCore on pixels: brightest sky (p99 of sky pixels) / forge core (p98 of the bed rect), exposed HDR
        // r3: only when the glowing bed is really seen (raycast), else ok with value "n/a" (it failed in door / trough views
        // where walls hide the bed: the bed rect then held wall pixels)
        const forgeOn = ctx.env.forge > 0.05;
        const ratio = hm.coreVisible && hm.skyP99 != null && hm.coreP98 ? hm.skyP99 / hm.coreP98 : null;
        inv.push({ name: 'skyBelowForgeCore', ok: !forgeOn || ratio == null || ratio < 1, value: ratio == null ? 'n/a' : +ratio.toFixed(4),
          method: 'pixels: sky p99 / forge-bed p98 (exposed HDR, before tone mapping), only when the bed is seen'
            + (ratio == null ? (hm.coreVisible === false ? '; forge core hidden from this camera' : '; sky or bed not in view') : '') });
        // apronFalloff: near edge / far edge of the apron in front of the opening; pixels when both are in view, gated at
        // night (dusk ≥ 0.8; at dusk the sky dominates both), light math at night otherwise
        const math = F?.apronMath ? F.apronMath() : null;
        // r3: the gate reads the forge's own light on the ground (lights on − off, same frame): the lifted night ambient, the
        // sky mirrored by the wet ground and the fog are the same in both frames. The total on-screen ratio is reported too.
        const px = hm.spillNear != null ? hm.spillNear / Math.max(hm.spillFar, 1e-6) : null;
        const pxTotal = hm.apronNear != null ? hm.apronNear / Math.max(hm.apronFar, 1e-6) : null;
        const night = ctx.env.dusk >= 0.8;
        const usePx = night && px != null && ctx.env.forge > 0.5;
        const val = usePx ? px : math?.ratio ?? null;
        inv.push({ name: 'apronFalloff', ok: ctx.env.forge < 0.5 || val == null || val > 2, value: val == null ? null : +val.toFixed(2),
          method: usePx ? 'pixels (night), forge light only (on − off): brightest of the first 3 visible ground samples on the key axis past the open front / median of the last 3 (5×5 medians, z 2.0–4.4 m)' : 'light math at night (forge key + glow with the wall occluder + night sky)',
          pixelsNow: px == null ? null : +px.toFixed(2), pixelsTotal: pxTotal == null ? null : +pxTotal.toFixed(2), lightMathNight: math ? +math.ratio.toFixed(2) : null, profile: hm.apronProfile ?? null });
      }
      let wl = null;
      try { wl = warmLeak(); } catch (e) { ctx.logError('post warmLeak', e); }
      if (wl) {
        inv.push({ name: 'warmLeakOutside', ok: wl.n === 0 || Math.abs(wl.diff) <= 3, value: wl.n === 0 ? 'n/a' : wl.diff,
          method: 'mean R−B (8-bit) of 5×5 ground windows 0.4 m outside the side and back walls, forge lights on − off, same frame', ...wl });
      }
      // r4 eye adaptation: state, positive control (?aetest), and the metered log average of a few fixed poses (off-screen)
      let aeInfo = null;
      try {
        aeInfo = L?.aeState ? L.aeState() : null;
        if (aeInfo) {
          aeInfo.post = { ...aeStats, asyncRead: isGL2 };
          inv.push({ name: 'aeConverged', ok: !aeInfo.active || aeInfo.aeConverged, value: aeInfo.aeExposureEV == null ? null : +(aeInfo.aeExposureEV - aeInfo.aeTargetEV).toFixed(3),
            method: '|exposure EV − target EV| < 0.1 (adapted), or adaptation off (inspect, ae=0, gray, clay)' });
          if (aeInfo.enabled && ctx.layout?.views) {
            const V = ctx.layout.views, poses = { hero: V.hero, shed: V.shed, bench: V.bench, ...(L.aePoses || {}) };
            const probe = {};
            for (const [k, pose] of Object.entries(poses)) {
              if (!pose?.pos) continue;
              const lg = aeMeterPose(pose);
              probe[k] = { logAvg: +lg.toFixed(3), targetEV: aeInfo.logHero == null ? null : +(aeInfo.evBase + L.aeOffset(lg - aeInfo.logHero)).toFixed(3) };
            }
            aeInfo.probes = probe;
            render();
          }
          const T = aeInfo.test;
          if (T) {
            const g = (at) => { const q = T.samples.find((x) => x.at === at); return q ? q.ev - q.target : null; };
            const g0 = g(0.2), g2 = g(2), g6 = g(6);
            const ok = g0 != null && g2 != null && g0 >= 0.3 && g2 < g0 && g2 > 0.4 * g0 && (g6 == null || g6 < g2);
            inv.push({ name: 'aeTest', ok, value: { gapAt02: g0 == null ? null : +g0.toFixed(3), gapAt2: g2 == null ? null : +g2.toFixed(3), gapAt6: g6 == null ? null : +g6.toFixed(3) },
              method: 'aetest: shed-side pose → hero at the switch; gap = exposure EV − target EV (> 0: darker than steady). Must start ≥ 0.3 EV dark and close slowly (τ ≈ 5 s)' });
          }
        }
      } catch (e) { ctx.logError('post ae check', e); }
      const spill = F?.spill ? F.spill() : null;
      const st = L?.state;
      const light = {
        tonemap: 'Khronos PBR Neutral (in post), grade contrast ' + FU.uContrast.value,
        ev100: L ? +L.ev.toFixed(2) : null, exposure: L ? +L.exposure.toFixed(3) : null,
        regions: m ? m.regions : null,
        ratios: {
          'forgeSpill/ambient (floor, stops)': spill ? +Math.log2(Math.max(spill.forgeLux, 1e-6) / Math.max(spill.ambLux, 1e-6)).toFixed(2) : null,
          'key:fill sun/sky (horizontal, stops)': st && st.sunLux > 0 ? +Math.log2(Math.max(1e-6, st.sunLux * Math.max(0, st.sunDir[1])) / st.E).toFixed(2) : null,
          'interior/exterior sky light at floor (stops)': L ? +Math.log2(L.skyVis([0, 0.16, 0], [0, 1, 0])).toFixed(2) : null,
        },
        lights: L?._check ? L._check(L.state).lightInfo : null,
        lux: st ? { sky: +st.E.toFixed(2), sun: +st.sunLux.toFixed(2), forgeFloor: spill ? +spill.forgeLux.toFixed(1) : null } : null,
        ae: aeInfo,
        hdr: hm ? Object.fromEntries(Object.entries(hm).map(([k, v]) => [k, typeof v === 'number' ? +v.toPrecision(4) : v])) : null,
        warnings: [],
      };
      if (m && m.regions.frame.clipHi > 0.02) light.warnings.push(`clipHi ${m.regions.frame.clipHi} > 2 %`);
      return { invariants: inv, light, info: m ? { nonGrayPx: m.nonGray, nanPx: m.nan, grayMax: m.grayMax, grayReplaced: grayStats.replaced, grayCustomShaders: grayStats.keptCustom } : {} };
    },
    dispose() { for (const t of [sceneTarget, b2, b4a, b4b, b8a, b8b, readRT, aeRT, calibRT]) t?.dispose(); },
  };
}
