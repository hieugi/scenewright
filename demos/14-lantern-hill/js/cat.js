// Lantern Hill: the round cat (module 'cat', contract in SCENE-BRIEF.md §3b).
// Loads ./assets/cat.glb (built by tools/build-cat.py: one smooth skinned body mesh + face mesh + two stubby arms,
// 13 bones), paints the ginger tabby coat in code in the round-2 style (flat gouache fills, drawn stripe marks, crayon
// texture; COAT_GLSL) and moves it as a bouncy cartoon with a jelly body (scenewright-animation game-feel.md §1–2,
// secondary.md §1 and §5):
//   - distance-driven gait phase, diagonal paw pairs, planted paws locked in world space and re-stepped (never dragged)
//     when a turn or slope carries the body away. Walk / run move like a Khitruk cut-out character (round 6, the user):
//     waddle roll, soft bob, gentle contact squash, ears, arms and tail sway, all smooth functions of the step phase
//     (blended by walkF), no spring kicked per step; lean is a well-damped spring; eased turning with a bank;
//   - jelly ONLY for the hop: anticipation squash while game.js holds 'hop' on the ground (windup), stretch kick on
//     take-off with the arms flung up, landing kick on a lightly damped squash spring, the top half ringing 2-3 times on
//     its own spring (top lags the base), a sideways shear ripple and a girth ripple travelling up (JELLY_GLSL). Kicks
//     only ADD velocity (no reset, no hold); slope micro-drops are not landings. Volume kept (sx = sz = 1/sqrt(sy));
//   - idle breathing, turning a little toward the camera after 1.5 s, ear flicks; tail and ears are springs; a spin-hop
//     celebration with raised arms on 'all:lit'.
// Reads ctx.state.cat (owned by game.js) and only writes it in the test driver (?catdemo=1, and only without game.js).
// Emits 'cat:step' on paw contact frames.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Mirrors the constants of tools/build-cat.py, in glTF axes (Y up, the cat faces +Z, its left is +X).
const CAT_SHAPE = {
  center: new THREE.Vector3(0, 0.272, 0), radii: new THREE.Vector3(0.256, 0.252, 0.25),
  paws: { 'paw.FL': [0.1, 0.112], 'paw.FR': [-0.1, 0.112], 'paw.BL': [0.104, -0.1], 'paw.BR': [-0.104, -0.1] },
  tailRoot: new THREE.Vector3(0.07, 0.12, -0.205),
  eye: { x: 0.098, y: 0.262 }, mouthY: 0.222,
};
const COLORS = {   // round 5: more saturated ginger, darker strokes, whiter cream so the cat pops from roofs and path
  ginger: '#e0601a', stripe: '#5a2410', cream: '#fbf2e2', earPink: '#ec9a98', blush: '#e07780', face: '#2b201b',
  whisker: '#5b463a', outlineCream: '#fbf1dc', outlineDark: '#3a2216', shadow: '#c9a8a0', crayonDark: '#8a6a5a', crayonLight: '#fff3df',
};
// Arm nub of the +x side, from build-cat.py arm_frame() in glTF axes: shoulder (sunk) and unit direction.
const ARM_S = { value: new THREE.Vector3(0.1479, 0.1697, 0.1333) }, ARM_D = { value: new THREE.Vector3(0.5064, -0.6583, 0.5570) };
// Jelly ring frequency (Hz). audio.js has the same constant (JIGGLE_HZ) for the boing wobble: keep them equal.
export const JIGGLE_HZ = 6.5;
const PAIR = { 'paw.FL': 0, 'paw.BR': 0, 'paw.FR': 1, 'paw.BL': 1 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const cleanName = (n) => String(n || '').replace(/[.\s:/[\]]/g, '');

// ---- small deterministic noise (coat mottling on the CPU) ----------------------------------------------------------
function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

// ---- coat colour per vertex from the bind-pose position and normal ---------------------------------------------
function coatColors(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
  const col = new Float32Array(n * 3);
  const C = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, new THREE.Color(v)]));
  const { center, radii } = CAT_SHAPE;
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nz = nor ? nor.getZ(i) : 0;
    const ex = x / radii.x, ey = (y - center.y) / radii.y, ez = z / radii.z;
    const shell = Math.hypot(ex, ey, ez) - 1;                     // > 0 outside the ball (ears, tail, paws)
    const elev = ey, facing = ez;
    c.copy(C.ginger);
    // tabby stripes: bands radiating from the crown (they read as vertical marks on the forehead, curved bands on the
    // sides and back), warped so they wobble like brush strokes
    const az = Math.atan2(x, -z);
    const warp = 0.9 * Math.sin(elev * 3.1 + az * 1.7) + 0.5 * (vnoise(x * 9, y * 9, z * 9) - 0.5);
    const band = Math.sin(az * 7 + warp);
    const faceZone = smooth(0.25, 0.65, facing) * (1 - smooth(0.32, 0.55, elev));
    let mask = smooth(-0.2, 0.25, elev + 0.45 * Math.max(0, -facing)) * (1 - faceZone);
    mask *= 1 - smooth(-0.1, 0.25, -elev - 0.35);               // no stripes on the lower belly
    const tail = z < -0.19 && y < 0.34 && x > 0.02;
    let stripe = smooth(0.25, 0.7, band) * mask;
    if (tail) {
      const d = Math.hypot(x - CAT_SHAPE.tailRoot.x, y - CAT_SHAPE.tailRoot.y, z - CAT_SHAPE.tailRoot.z);
      stripe = smooth(0.2, 0.75, Math.sin(d * 55 + 0.6)) * smooth(0.02, 0.05, d);
    }
    c.lerp(C.stripe, 0.72 * stripe);
    // cream muzzle (around the mouth), cream belly, cream paw tips
    const mx = x / 0.07, my = (y - (CAT_SHAPE.mouthY + 0.006)) / 0.042;
    const muzzle = (1 - smooth(0.55, 1.0, Math.hypot(mx, my))) * smooth(0.5, 0.8, facing);
    const belly = smooth(-0.4, -0.75, elev) * smooth(0.0, 0.5, facing + 0.1);
    const paw = smooth(0.05, 0.02, y) * (shell > -0.02 ? 1 : 0.6);
    c.lerp(C.cream, clamp(Math.max(muzzle * 0.8, belly * 0.75, paw * 0.4), 0, 1));
    // pink inner ears: outside the ball, high up, on the front face of the ear
    const ear = smooth(0.03, 0.12, shell) * smooth(0.38, 0.44, y) * smooth(0.15, 0.55, nz);
    c.lerp(C.earPink, 0.85 * ear * (tail ? 0 : 1));
    // blush ovals on the cheeks
    for (const s of [-1, 1]) {
      const bx = (x - s * 0.155) / 0.05, by = (y - 0.224) / 0.03;
      c.lerp(C.blush, 0.8 * (1 - smooth(0.6, 1.0, Math.hypot(bx, by))) * smooth(0.3, 0.6, facing));
    }
    // mottled watercolour: low-frequency value wobble (granulation proper is in the shader)
    const m = 0.92 + 0.16 * vnoise(x * 14 + 3.1, y * 14, z * 14) + 0.06 * (vnoise(x * 40, y * 40, z * 40 + 7) - 0.5);
    col[i * 3] = c.r * m; col[i * 3 + 1] = c.g * m; col[i * 3 + 2] = c.b * m;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// The coat, painted in the fragment shader from the bind pose (moves with the skin, crisp at any distance), in the
// round-2 style (Khitruk's Winnie-the-Pooh, 1969): flat opaque gouache fills with hard, slightly ragged edges, stripes as
// drawn brush marks, crayon / dry-brush texture inside (hatching, specks, streaks), no gradients of its own. The vertex
// colours stay as the fallback if the patch cannot apply. The vertex part adds the jelly deformation (shear of the top
// over the base + a ripple travelling up), driven by spring states in `uJelly`; the face mesh gets the same deformation.
// Chains any existing onBeforeCompile (paint.js), program key '<paint key>|cat-*'.
const COAT_GLSL = /* glsl */`
varying vec3 vCatP; varying vec3 vCatN;
uniform vec3 uCatCol[8];   // ginger, stripe, cream, earPink, blush, ginger shadow, crayon dark, crayon light
uniform float uCatArm; uniform vec3 uArmS; uniform vec3 uArmD;   // the arm nubs: shoulder and direction (+x side)
uniform float uCatMarks, uCatSleep;   // forehead marks on/off (debug), closed eyes (asleep)
float catH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float catN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(catH(i), catH(i + vec3(1,0,0)), f.x), mix(catH(i + vec3(0,1,0)), catH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(catH(i + vec3(0,0,1)), catH(i + vec3(1,0,1)), f.x), mix(catH(i + vec3(0,1,1)), catH(i + vec3(1,1,1)), f.x), f.y), f.z); }
// a hard edge whose position wobbles a little: a drawn shape, not a gradient (aa over one pixel)
float catEdge(float v, float e) { float w = max(fwidth(v), 1e-4); return smoothstep(e - w, e + w, v); }
vec3 catCoat(vec3 p, vec3 n) {
  vec3 q = vec3(p.x / 0.256, (p.y - 0.272) / 0.252, p.z / 0.25);
  float shell = length(q) - 1.0, elev = q.y, facing = q.z;
  float rag = catN(p * 38.0) - 0.5;                                   // ragged brush edge
  vec3 col = uCatCol[0];
  // round 5: tapered painted strokes instead of flat bands. Each stroke follows the body side to side (angle around
  // the x axis from the back, bent down at its ends); it is thickest on the spine and tapers to a point toward the
  // side, each stroke with its own length, ragged edge and a dry-brush break; three short marks on the forehead.
  float th = atan(q.y, -q.z) + 0.35 * q.x * q.x;
  float P = 0.46, si = floor((th - 0.12) / P), dc = abs(th - 0.12 - (si + 0.5) * P);   // stroke index, angle off its centre
  float sh = catH(vec3(si, 3.1, 7.7));
  float onBack = step(0.0, si) * step(si, 3.0);                                     // 4 strokes: back to crown
  float xl = 0.5 + 0.28 * sh, ax = abs(q.x) + 0.08 * sin(si * 2.3 + q.y * 3.0);
  float taper = clamp(1.0 - pow(ax / xl, 1.6), 0.0, 1.0);
  float hw = P * (0.26 + 0.06 * sh) * taper * (1.0 - 0.25 * smoothstep(1.3, 1.9, th));  // thinner toward the crown
  float brk = smoothstep(0.18, 0.3, catN(vec3(q.x * 7.0 + si * 5.0, th * 2.0, 1.3)));    // dry-brush gaps along it
  float stripe = onBack * (1.0 - catEdge(dc + rag * 0.05 - hw, 0.0)) * mix(0.55, 1.0, brk) * step(0.002, hw);
  // forehead (round 6): the three hard dark spikes read as thorns poking out of the head. Now three short SOFT fur
  // strokes, widest where they leave the crown and tapering down INTO the forehead, soft-edged, half strength
  for (int i = -1; i <= 1; i++) {
    float cx = float(i) * 0.05, top = 0.435, len = i == 0 ? 0.07 : 0.055;
    float v = clamp((top - p.y) / len, 0.0, 1.0);                      // 0 at the crown end, 1 at the tip
    float w = 0.011 * (1.0 - v) * step(top - len, p.y) * step(p.y, top);
    float d = abs(p.x - cx - float(i) * 0.012 * v);
    float m = (1.0 - smoothstep(w * 0.3, w + 0.005, d)) * smoothstep(0.0, 0.2, v) * (1.0 - smoothstep(0.75, 1.0, v));
    stripe = max(stripe, 0.5 * m * step(0.5, uCatMarks) * step(uCatMarks, 1.5) * step(0.45, facing) * step(0.001, w));
  }
  if (uCatMarks > 1.5) {   // debug only (?check, __catDebug): the round-5 hard spikes, to compare
    for (int i = -1; i <= 1; i++) {
      float cx = float(i) * 0.06, len = i == 0 ? 0.085 : 0.065;
      float v = clamp((p.y - 0.33) / len, 0.0, 1.0);
      float w = 0.011 * (1.0 - v * v) * step(0.33, p.y) * step(p.y, 0.33 + len);
      float m = 1.0 - catEdge(abs(p.x - cx - float(i) * 0.02 * v) + rag * 0.006 - w, 0.0);
      stripe = max(stripe, m * step(0.45, facing) * step(0.001, w));
    }
  }
  bool tail = p.z < -0.19 && p.y < 0.34 && p.x > 0.02;
  if (tail) { float d = length(p - vec3(0.07, 0.12, -0.205)); stripe = catEdge(sin(d * 55.0 + 0.6) + rag * 0.4, 0.35) * step(0.03, d); }
  bool arm = uCatArm > 0.5;
  if (arm) stripe = 0.0;
  col = mix(col, uCatCol[1], stripe);
  // cream: muzzle, belly, paw and arm tips (flat shapes with ragged edges)
  float muzzle = 1.0 - catEdge(length(vec2(p.x / 0.1, (p.y - 0.222) / 0.062)) + rag * 0.25, 1.0);
  muzzle *= step(0.5, facing);
  float bib = catEdge(facing + rag * 0.1, 0.62) * catEdge(-elev + rag * 0.1, 0.05);     // round 5: a clear white chest patch
  muzzle = max(muzzle, bib);
  float belly = catEdge(-elev + rag * 0.12, 0.62) * step(0.05, facing + 0.15);
  float paw = 1.0 - catEdge(p.y + rag * 0.01, 0.03);
  float armTip = arm ? catEdge(dot(vec3(abs(p.x), p.y, p.z) - uArmS, uArmD) / 0.105 + rag * 0.1, 0.86) : 0.0;
  col = mix(col, uCatCol[2], max(max(muzzle, belly), max(paw * 0.85, armTip)));
  // pink inner ears and blush ovals
  float ear = step(0.03, shell) * step(0.39, p.y) * catEdge(n.z + rag * 0.15, 0.18) * (tail ? 0.0 : 1.0) * (arm ? 0.0 : 1.0);
  col = mix(col, uCatCol[3], ear);
  for (int i = 0; i < 2; i++) {
    float sx = i == 0 ? -1.0 : 1.0;
    float b = 1.0 - catEdge(length(vec2((p.x - sx * 0.152) / 0.046, (p.y - 0.224) / 0.028)) + rag * 0.3, 1.0);
    col = mix(col, uCatCol[4], b * 0.9 * step(0.3, facing));
  }
  // closed eyes while asleep (the bead eyes of the face mesh are discarded): a soft downward bow, ink brown
  if (uCatSleep > 0.5 && !arm) {
    for (int i = 0; i < 2; i++) {
      float sx = i == 0 ? -1.0 : 1.0;
      float dx = (p.x - sx * 0.098) / 0.026;
      float yc = 0.262 - 0.011 * (1.0 - dx * dx);
      float lid = (1.0 - smoothstep(0.003, 0.0055, abs(p.y - yc))) * (1.0 - smoothstep(0.9, 1.05, abs(dx))) * step(0.4, facing);
      col = mix(col, vec3(0.17, 0.12, 0.1), lid);
    }
  }
  // one flat shadow shape low on the ball (the only modelling, a darker gouache tone, hard edge)
  float shade = catEdge(-elev - 0.25 * facing + rag * 0.25, 0.48) * (1.0 - belly) * (1.0 - paw);
  col = mix(col, col * uCatCol[5], shade * 0.8);
  // crayon / dry brush inside the fills: hatching that fades out before it aliases, specks, streaks
  float hp = dot(p, vec3(0.62, 0.55, 0.55)) * 260.0;
  float hatch = smoothstep(0.55, 0.9, sin(hp + 6.0 * catN(p * 14.0))) * smoothstep(0.5, 1.6, 1.0 / max(fwidth(hp), 1e-3));
  float speck = step(0.86, catN(p * 170.0)) * smoothstep(0.4, 1.5, 0.02 / max(fwidth(p.y) * 30.0, 1e-4));
  float streak = catN(vec3(p.x * 6.0, p.y * 60.0, p.z * 6.0));
  col = mix(col, col * uCatCol[6], 0.07 * hatch * catN(p * 6.0 + 2.0) + 0.1 * speck);
  col = mix(col, col * uCatCol[7], 0.06 * smoothstep(0.62, 0.9, streak));
  return col;
}
`;
const JELLY_GLSL = /* glsl */`
  { // jelly: the top half squashes on its own lagging phase (volume kept per slice), the base spreads after a
    // landing, the top lags the base sideways (shear grows with height²) and a ripple of girth travels up the body
    float jh = clamp(transformed.y / 0.5, 0.0, 1.3);
    float up = smoothstep(0.2, 1.0, jh);
    float f = max(0.4, 1.0 + uJelly2.x * up);                  // f = 1 below y = 0.1 (up = 0 there)
    transformed.y = 0.1 + (transformed.y - 0.1) * f;
    transformed.xz *= inversesqrt(f);
    transformed.xz *= 1.0 + uJelly2.y * (1.0 - smoothstep(0.0, 0.55, jh)) - 0.5 * uJelly2.y * smoothstep(0.45, 1.0, jh);
    transformed.xz += uJelly.xy * jh * jh;
    float rip = uJelly.z * sin(6.2832 * 1.15 * jh - uJelly.w) * smoothstep(0.0, 0.3, jh);
    transformed.xz *= 1.0 + rip;
  }
`;
function addCatShading(mat, jellyU, jelly2U, colorsU, { coat = true, arm = false } = {}) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(mat, shader, r);
    shader.uniforms.uJelly = jellyU; shader.uniforms.uJelly2 = jelly2U;
    if (shader.vertexShader.includes('#include <skinning_vertex>')) {
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform vec4 uJelly; uniform vec4 uJelly2;\nvarying vec3 vCatP; varying vec3 vCatN;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCatP = position; vCatN = normal;')
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + JELLY_GLSL);
    }
    if (!coat && shader.fragmentShader.includes('#include <color_fragment>') && shader.vertexShader.includes('vCatP = position')) {
      // face: the bead eyes disappear while asleep (closed lids are painted on the coat)
      shader.uniforms.uCatSleep = CAT_U.uCatSleep;
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vCatP; uniform float uCatSleep;\nvoid main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  if (uCatSleep > 0.5 && abs(vCatP.y - 0.262) < 0.032 && abs(abs(vCatP.x) - 0.098) < 0.032) discard;');
    }
    if (!coat || !shader.fragmentShader.includes('#include <color_fragment>') || !shader.vertexShader.includes('vCatP = position')) return;
    shader.uniforms.uCatCol = colorsU; shader.uniforms.uCatMarks = CAT_U.uCatMarks; shader.uniforms.uCatSleep = CAT_U.uCatSleep;
    shader.uniforms.uCatArm = { value: arm ? 1 : 0 }; shader.uniforms.uArmS = ARM_S; shader.uniforms.uArmD = ARM_D;
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', COAT_GLSL + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = catCoat(vCatP, normalize(vCatN));');
  };
  // distinct keys: three skips onBeforeCompile (and so these uniforms) for a material that reuses a cached program
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + (!coat ? '|cat-jelly' : arm ? '|cat-arm' : '|cat-coat');
  mat.needsUpdate = true;
  return mat;
}

// Round 5 readability: a sticker outline around the silhouette, drawn as two inverted hulls (back faces pushed out
// along the normal in SCREEN space, so the width holds in pixels at the 17 m follow camera and stays thin up close):
// a cream / paper band, then a thin dark-brown line outside it. Widths are in pixels at 1080 lines and wobble along
// the body (hand-drawn line), boiling at 8 fps like old film. Same skinning and jelly deformation as the coat.
const CAT_U = { uCatMarks: { value: 1 }, uCatSleep: { value: 0 } };   // shared by coat and face programs
const HULL_UNIFORMS = { uOutRes: { value: 1080 }, uOutBoil: { value: 0 }, uOutNear: { value: 1 } };
function hullMaterial(jellyU, jelly2U, colorHex, px, wobble, key, depthPush) {
  const color = { value: new THREE.Color(colorHex) }, width = { value: px };
  const m = new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.BackSide });
  if (depthPush) { m.polygonOffset = true; m.polygonOffsetFactor = depthPush; m.polygonOffsetUnits = depthPush * 4; }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, HULL_UNIFORMS, { uJelly: jellyU, uJelly2: jelly2U, uOutW: width, uOutCol: color });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform vec4 uJelly; uniform vec4 uJelly2; uniform float uOutW, uOutRes, uOutBoil, uOutNear;\nvoid main() {')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + JELLY_GLSL)
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    #ifdef USE_SKINNING
      vec3 hn = normalize( transformedNormal );
    #else
      vec3 hn = normalize( normalMatrix * normal );
    #endif
    float aspect = projectionMatrix[ 1 ][ 1 ] / projectionMatrix[ 0 ][ 0 ];
    vec2 dir = ( projectionMatrix * vec4( hn, 0.0 ) ).xy * vec2( aspect, 1.0 );   // in pixel-proportional units
    dir = dir / max( length( dir ), 1e-5 ) * vec2( 1.0 / aspect, 1.0 );
    vec3 wp = position * 23.0 + uOutBoil * vec3( 1.7, 2.3, 0.9 );
    float wob = 1.0 + ${wobble.toFixed(2)} * ( sin( wp.x ) * sin( wp.y * 1.3 ) + 0.5 * sin( wp.z * 2.1 + wp.x ) );
    gl_Position.xy += dir * uOutW * wob * uOutNear * ( 2.0 / uOutRes ) * gl_Position.w;
  }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uOutCol;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = uOutCol;');
  };
  m.customProgramCacheKey = () => key;
  m.userData.outColor = color; m.userData.outWidth = width;
  return m;
}
// a soft painted contact shadow right under the paws (dark, ragged edge), on top of the light module's wider ellipse
function contactShadowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    uniforms: { uAlpha: { value: 0.6 }, uCol: { value: new THREE.Color('#2e1a12') } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uAlpha; uniform vec3 uCol;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 d = (vUv - 0.5) * 2.0;
        float r = length(d) + (n(vUv * 9.0) - 0.5) * 0.18 + (n(vUv * 31.0) - 0.5) * 0.06;
        float a = uAlpha * (1.0 - smoothstep(0.62, 0.98, r)) * (0.85 + 0.15 * n(vUv * 40.0));
        gl_FragColor = vec4(uCol, a);
      }`,
  });
}

// ---- springs (semi-implicit, sub-stepped at 120 Hz so the motion is the same at any frame rate) --------------------
function spring(freqHz, zeta) { return { x: 0, v: 0, w: 2 * Math.PI * freqHz, z: zeta }; }
function springStep(s, target, dt) {
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (s.w * s.w * (target - s.x) - 2 * s.z * s.w * s.v) * h; s.x += s.v * h; }
  return s.x;
}

export async function create(ctx) {
  const { scene, layout, params, events } = ctx;
  const reduced = !!ctx.reducedMotion;
  const amp = reduced ? 0.5 : 1;                      // softer squash and bounce under reduced motion
  const demo = params.has('catdemo') && params.get('catdemo') !== '0';
  const catcam = params.get('catcam');

  // holder (world position, heading) -> fx (celebration lift and spin) -> squash (scale about the floor) -> model
  const holder = new THREE.Group(); holder.name = 'cat';
  const fx = new THREE.Group(); const squash = new THREE.Group();
  holder.add(fx); fx.add(squash); scene.add(holder);

  // ---- load the GLB, or fall back to a code ball ----------------------------------------------------------------
  let modelLoaded = false, triangles = 0;
  const bones = {};
  const materials = [];
  const jellyU = { value: new THREE.Vector4() }, jelly2U = { value: new THREE.Vector4() };
  const colorsU = { value: ['ginger', 'stripe', 'cream', 'earPink', 'blush', 'shadow', 'crayonDark', 'crayonLight'].map((k) => new THREE.Color(COLORS[k])) };
  const furMat = addCatShading(ctx.paint.make({ kind: 'cat', color: '#ffffff', vertexColors: true }), jellyU, jelly2U, colorsU);
  const armMat = addCatShading(ctx.paint.make({ kind: 'cat', color: '#ffffff', vertexColors: true }), jellyU, jelly2U, colorsU, { arm: true });
  const faceMat = addCatShading(ctx.paint.make({ kind: 'cat', color: COLORS.face }), jellyU, jelly2U, colorsU, { coat: false });
  materials.push(furMat, armMat, faceMat);
  for (const m of [furMat, armMat, faceMat]) m.userData.uKind?.value?.set?.(0.15, 0.0, 0.9, 0);   // gouache: flat, few tones
  // sticker outline (round 5): cream band + thin dark-brown line outside it, on the coat and arm meshes (not the face)
  const hullCream = hullMaterial(jellyU, jelly2U, COLORS.outlineCream, 6.5, 0.22, 'cat-hull-cream', 1);
  const hullDark = hullMaterial(jellyU, jelly2U, COLORS.outlineDark, 9.5, 0.3, 'cat-hull-dark', 2);
  materials.push(hullCream, hullDark);
  const coatMeshes = [], hulls = [], faceMeshes = [];
  function addHulls(o) {
    for (const hm of [hullCream, hullDark]) {
      const h = o.isSkinnedMesh ? new THREE.SkinnedMesh(o.geometry, hm) : new THREE.Mesh(o.geometry, hm);
      if (o.isSkinnedMesh) h.bind(o.skeleton, o.bindMatrix);
      h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale);
      h.name = o.name + '-outline'; h.castShadow = false; h.receiveShadow = false; h.frustumCulled = false;
      h.userData.noOcclude = true;
      o.parent.add(h); hulls.push(h);
    }
  }
  // painted contact shadow under the paws (scene level: stays on the ground while the cat hops)
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.5).rotateX(-Math.PI / 2), contactShadowMaterial());
  contact.name = 'cat-contact-shadow'; contact.renderOrder = 1; contact.frustumCulled = false;
  scene.add(contact); materials.push(contact.material);
  try {
    const gltf = await new GLTFLoader().loadAsync(new URL('../assets/cat.glb', import.meta.url).href);
    const root = gltf.scene;
    root.traverse((o) => {
      if (o.isBone) bones[cleanName(o.name)] = o;
      if (o.isMesh) {
        const isFace = /face/i.test(o.material?.name || '') || /face/i.test(o.name);
        o.geometry.computeBoundingSphere();
        if (!isFace) { coatColors(o.geometry); o.material = /arm/i.test(o.name) ? armMat : furMat; coatMeshes.push(o); } else { o.material = faceMat; faceMeshes.push(o); }
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      }
    });
    squash.add(root);
    for (const o of coatMeshes) addHulls(o);
    modelLoaded = !!bones.body;
    if (!modelLoaded) console.warn('cat: assets/cat.glb has no "body" bone; rebuild it with tools/build-cat.py');
  } catch (e) {
    console.warn('cat: could not load assets/cat.glb (build it with tools/build-cat.py); using the code fallback ball.', e?.message || e);
  }
  if (!modelLoaded) {
    // fallback: a ball with two ears, painted by the same vertex-colour coat, no rig (body motion still works)
    const g = new THREE.SphereGeometry(1, 40, 24);
    g.scale(CAT_SHAPE.radii.x, CAT_SHAPE.radii.y, CAT_SHAPE.radii.z); g.translate(0, CAT_SHAPE.center.y, 0);
    coatColors(g);
    const ball = new THREE.Mesh(g, furMat); ball.castShadow = true;
    const body = new THREE.Bone(); body.name = 'body';
    squash.add(body); body.add(ball); addHulls(ball);
    for (const s of [1, -1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.11, 16), furMat);
      ear.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ear.geometry.attributes.position.count * 3).fill(0.8), 3));
      ear.position.set(s * 0.16, 0.47, 0.02); ear.rotation.z = -s * 0.6; ear.scale.z = 0.45; body.add(ear);
    }
    bones.body = body;
    triangles = g.index.count / 3 + 2 * 32;
  }

  // ---- face extras on the body bone: whiskers (thin lines) --------------------------------------------------------
  let whiskers = null;
  squash.updateMatrixWorld(true);
  const surfFront = (x, y, off = 0) => {
    const { center, radii } = CAT_SHAPE;
    const u = x / radii.x, w = (y - center.y) / radii.y;
    const z = radii.z * Math.sqrt(Math.max(0, 1 - u * u - w * w));
    const n = new THREE.Vector3(x / radii.x ** 2, (y - center.y) / radii.y ** 2, z / radii.z ** 2).normalize();
    return new THREE.Vector3(x, y, z).addScaledVector(n, off);
  };
  {
    const pts = [];
    for (const s of [-1, 1]) {
      for (const [dy, len] of [[0.012, 0.15], [0, 0.17], [-0.012, 0.15]]) {
        const a = surfFront(s * 0.075, CAT_SHAPE.mouthY + 0.008 + dy * 0.5, 0.004);
        const b = surfFront(s * 0.2, CAT_SHAPE.mouthY + 0.008 + dy * 2.2, 0.004);
        const dir = b.clone().sub(a).normalize();
        pts.push(a, a.clone().addScaledVector(dir, len));
      }
    }
    const inv = new THREE.Matrix4().copy(bones.body.matrixWorld).invert();
    const geo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.applyMatrix4(inv)));
    const mat = new THREE.LineBasicMaterial({ color: COLORS.whisker, transparent: true, opacity: 0.75 });
    materials.push(mat);
    whiskers = new THREE.LineSegments(geo, mat); whiskers.name = 'cat-whiskers'; whiskers.frustumCulled = false;
    bones.body.add(whiskers);
  }

  // ---- sleep letters "zzZ" (round 6): three hand-lettered Z's drawn on a canvas in code (no fonts), one draw call;
  // each grows, drifts up and fades in a loop; ink brown by day, lilac-cream at night (never brighter than the paper)
  const zzz = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    // two layers in one texture: a paper halo (blue, r = 0) under the ink letter (white, r = 1), so the letter reads
    // on grass, path and roofs alike; the shader colours ink and halo separately (day / night)
    g.lineCap = 'round'; g.lineJoin = 'round';
    const zPath = () => { g.beginPath(); g.moveTo(30, 34); g.quadraticCurveTo(63, 27, 97, 33);   // top bar, a little bowed
      g.quadraticCurveTo(72, 58, 32, 95);                                                          // wobbly diagonal
      g.quadraticCurveTo(66, 89, 99, 96); };                                                       // bottom bar
    g.strokeStyle = '#0000ff'; g.lineWidth = 34; zPath(); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 15; zPath(); g.stroke();
    const tex = new THREE.CanvasTexture(cv);
    const geo = new THREE.BufferGeometry();
    const corner = [], idx = [], pos = [], index = [];
    for (let k = 0; k < 3; k++) {
      for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { corner.push(cx, cy); idx.push(k); pos.push(0, 0, 0); }
      index.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
    geo.setAttribute('aIdx', new THREE.Float32BufferAttribute(idx, 1));
    geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTex: { value: tex }, uT: { value: 0 }, uShow: { value: 0 }, uCol: { value: new THREE.Color('#4a2c1c') }, uHalo: { value: new THREE.Color('#efe2c4') } },
      vertexShader: `attribute vec2 aCorner; attribute float aIdx; uniform float uT, uShow; varying vec2 vUv; varying float vA;
        void main() {
          float ph = fract(uT * 0.3 + aIdx / 3.0);                       // each letter: born small, grows, rises, fades
          // letters stay smaller than their spacing (a third of the path apart: 0.17 m across, 0.26 m up at k = 1),
          // so they never merge into one zigzag; size and path scale with the distance (nearly constant on screen),
          // and the path stays just above the head (a short rising diagonal, not a trail across the village)
          float sz = 0.11 + 0.14 * ph, tilt = 0.15 * sin(ph * 5.0 + aIdx * 2.0) - 0.1;
          vec2 c = vec2(0.14 + 0.5 * ph + 0.03 * sin(ph * 7.0 + aIdx), 0.08 + 0.78 * ph);
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float k = clamp(-mv.z / 9.0, 0.55, 1.7);
          vec2 q = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * aCorner * sz;
          mv.xy += (c + q) * k;
          gl_Position = projectionMatrix * mv;
          vUv = aCorner + 0.5;                                           // CanvasTexture is already flipY: no flip here
          vA = uShow * smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.75, 1.0, ph));
        }`,
      fragmentShader: `uniform sampler2D uTex; uniform vec3 uCol, uHalo; varying vec2 vUv; varying float vA;
        void main() { vec4 tx = texture2D(uTex, vUv); float a = tx.a * vA; if (a < 0.01) discard;
          float ink = tx.r;                                               // texture is not premultiplied
          gl_FragColor = vec4(mix(uHalo, uCol, ink), a * mix(0.85, 1.0, ink)); }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'cat-zzz'; m.frustumCulled = false; m.renderOrder = 2; m.visible = false; m.raycast = () => {};
    scene.add(m); materials.push(mat);
    return m;
  })();
  const zzzDay = new THREE.Color('#4a2c1c'), zzzNight = new THREE.Color('#d8cfe2');
  const haloDay = new THREE.Color('#efe2c4'), haloNight = new THREE.Color('#2e2a48');   // paper by day, indigo at night

  // ---- bone helpers: rotations and offsets written in model (character) space -----------------------------------
  const rest = new Map();
  const rootQ = new THREE.Quaternion(); squash.getWorldQuaternion(rootQ); rootQ.invert();
  for (const b of Object.values(bones)) {
    const W = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ);
    const P = b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ) : new THREE.Quaternion();
    rest.set(b, { q0: b.quaternion.clone(), p0: b.position.clone(), W, Wi: W.clone().invert(), Pi: P.clone().invert() });
  }
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  function poseBone(b, rx, ry, rz, off) {       // rotation (XYZ euler, model axes) about the bone head, offset in model space
    if (!b) return;
    const r = rest.get(b);
    _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    b.quaternion.copy(r.q0).multiply(r.Wi.clone().multiply(_q).multiply(r.W));
    b.position.copy(r.p0);
    if (off) b.position.add(_v.copy(off).applyQuaternion(r.Pi));
  }
  const pawNames = Object.keys(CAT_SHAPE.paws);
  const ear = { L: bones.earL, R: bones.earR };
  const tailB = [bones.tail1, bones.tail2, bones.tail3];
  const armB = { L: bones.armL, R: bones.armR };
  // round 5: bigger, longer nubs (bone Y = along the arm). Round 6: the 1.3 radial scale pushed the sunk base of the nub
  // out of the ball (measured 17 mm at rest, 33 mm in a swing); now 1.18 radial and the shoulder sunk 1.8 cm deeper
  // (ARM_INSET along the arm axis), the length scale keeps the visible part as long
  for (const b of Object.values(armB)) b?.scale.set(1.18, 1.65, 1.18);
  const ARM_INSET = 0.018;
  const armInset = { L: ARM_D.value.clone().multiplyScalar(-ARM_INSET), R: ARM_D.value.clone().multiplyScalar(-ARM_INSET) };
  armInset.R.x *= -1;
  // inner parts (round 6, user: "something sticks out"): arm vertices that sit inside the ball in the bind pose; the
  // check maps their skinned position back into the body's rest frame and measures how far they leave the ball
  squash.updateMatrixWorld(true);
  const bodyRestRel = new THREE.Matrix4().copy(squash.matrixWorld).invert().multiply(bones.body.matrixWorld);
  const ellE = (v) => Math.hypot(v.x / CAT_SHAPE.radii.x, (v.y - CAT_SHAPE.center.y) / CAT_SHAPE.radii.y, v.z / CAT_SHAPE.radii.z);
  const innerVerts = [];
  for (const o of coatMeshes) {
    if (!/arm/i.test(o.name) || !o.isSkinnedMesh) continue;
    const pa = o.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); if (ellE(v) < 0.94) innerVerts.push([o, i]); }   // >= 1.5 cm inside
  }
  let innerOut = 0, innerOutMax = 0, innerFrame = 0;
  const _pv = new THREE.Vector3(), _pm = new THREE.Matrix4();
  function measureInner() {
    if (!innerVerts.length) return;
    _pm.copy(bones.body.matrixWorld).invert().premultiply(bodyRestRel);       // world -> body rest, model space
    let mx = 0;
    for (const [o, i] of innerVerts) {
      o.getVertexPosition(i, _pv); _pv.applyMatrix4(o.matrixWorld).applyMatrix4(_pm);
      mx = Math.max(mx, (ellE(_pv) - 1) * 0.25);
    }
    innerOut = Math.max(0, mx); innerOutMax = Math.max(innerOutMax, innerOut);
  }
  if (params.has('check')) {    // test-only handles: forehead marks (0 off, 1 soft, 2 the round-5 spikes), parts
    window.__catDebug = { u: CAT_U, parts: { body: coatMeshes.filter((o) => !/arm/i.test(o.name)), arms: coatMeshes.filter((o) => /arm/i.test(o.name)), face: faceMeshes, hulls, contact: [contact], zzz: [zzz] }, measureInner: () => { holder.updateMatrixWorld(true); measureInner(); return innerOut; } };
  }

  // ---- motion state ------------------------------------------------------------------------------------------------
  const st = ctx.state.cat;
  let hd = st.heading || 0, hdV = 0;              // displayed heading and its rate
  let phase = 0, stepCount = 0, walkF = 0, idleT = 0;
  let prevX = st.x, prevZ = st.z, prevY = st.y, wasGrounded = st.grounded !== false, prevVy = 0, lastAction = st.action;
  // jelly body (round 2): low damping so a landing rings 3-4 times over ~0.8 s; the top lags the base (shear spring)
  // round 5: the base settles fast (one rebound) and the ringing lives in the TOP half: a second damped spring for the
  // upper body's own squash/stretch over the base, kicked on take-off (the top is left behind), on landing (the top
  // keeps falling after the base has stopped) and on each step; it rings 2-3 visible times, the base stays planted.
  const sq = spring(JIGGLE_HZ, 0.2);            // base squash (sy - 1): one rebound
  const topS = spring(JIGGLE_HZ, 0.12);         // top half's extra squash over the base (shader uJelly2.x)
  let topPeak = 0, topWobbles = 0, topSign = 0, sinceLand = -1;
  let sqPose = 0;                               // held squash/stretch pose (anticipation, take-off, fall)
  const shear = [spring(JIGGLE_HZ, 0.11), spring(JIGGLE_HZ, 0.11)];
  const leanS = [spring(2.0, 0.9), spring(2.0, 0.9)];     // walk lean of the top from the acceleration: well damped   // top offset over the base, model x (side) and z (forward), m
  let ripA = 0, ripPh = 0, ripIn = 0;                      // girth ripple travelling up after a landing
  const armS = { L: [spring(4.2, 0.4), spring(4.6, 0.4)], R: [spring(4.2, 0.4), spring(4.6, 0.4)] };   // swing, raise
  const lean = spring(3.0, 0.85);                // forward lean, rocks back once on stop (secondary.md §5)
  const look = spring(1.6, 0.75); let lookTarget = 0, lookTimer = 3;
  const earS = { L: [spring(3.6, 0.22), spring(3.6, 0.22)], R: [spring(3.6, 0.22), spring(3.6, 0.22)] }; let flickTimer = 2.5;
  const tailS = [[spring(2.2, 0.3), spring(2.2, 0.3)], [spring(2.8, 0.28), spring(2.8, 0.28)], [spring(3.4, 0.26), spring(3.4, 0.26)]];
  const vel = new THREE.Vector3(), acc = new THREE.Vector3(); let bodyVy = 0, bodyAy = 0, prevBodyY = st.y;
  let celebrateT = -1, prevPawAir = false, airT = 0, jellyMax = 0;
  // idle moods (round 6): 'active' | 'waiting' (fidgets) | 'asleep' (loaf, closed eyes, zzZ); read from game.js
  // (st.mood); ?catmood=waiting|asleep|seq is a test override used only when game.js does not provide a mood
  const idleScale = clamp(+(params.get('idlescale') || 1) || 1, 1, 20);
  const FIDGETS = ['lookLR', 'lookCam', 'bounce', 'tap', 'swish', 'sigh'];
  let moodPrev = 'active', sleepF = 0, asleepT = 0, wakeT = 9, act = null, lastAct = '', fidgetGap = 1.2, jellyEvT = 9;
  let actsSet = new Set(), minVaried = Infinity, sleeps = 0, actRepeats = 0, zzzWrong = 0, asleepBad = 0, asleepFrames = 0;
  // paws: stance (planted in world space) / swing (gait or shuffle) / air
  const paws = pawNames.map((name) => ({
    name, bone: bones[cleanName(name)], rest: new THREE.Vector2(CAT_SHAPE.paws[name][0], CAT_SHAPE.paws[name][1]),
    mode: 'stance', plant: null, off: new THREE.Vector2(), from: new THREE.Vector2(), lift: 0, t: 0, dur: 0.12, f0: 0,
    gait: false, slide: 0,
  }));
  const recentSlides = [], recentDrift = [];
  let maxDriftNow = 0;

  const offTo = new THREE.Vector3();
  const toModel = (wx, wz, out) => {          // world xz -> squash-group local xz (undo heading, fx spin, squash scale)
    const dx = wx - holder.position.x, dz = wz - holder.position.z, a = -(hd + fx.rotation.y);
    const c = Math.cos(a), s = Math.sin(a);
    out.set((dx * c + dz * s) / squash.scale.x, (-dx * s + dz * c) / squash.scale.z);
    return out;
  };
  const pawWorld = (p, out) => { out.set(p.rest.x + p.off.x, 0, p.rest.y + p.off.y); squash.localToWorld(out); return out; };

  const unsub = events.on('all:lit', () => { if (celebrateT < 0) celebrateT = 0; });

  // ---- test driver: scripted walk / hop / run / stop / celebrate (only with ?catdemo=1 and no game.js) ------------
  const drv = { t: 0, s: 0, v: 0, air: 0, vy: 0, u0: 0, L: 1 };
  if (demo) {
    const P = layout.path.pts || [];
    let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
    drv.L = L || 30; drv.u0 = layout.path.nearest(layout.spawn.x, layout.spawn.z).u;
  }
  function driveDemo(dt) {
    drv.t += dt; const t = drv.t;
    let target = 0, action = 'idle';
    if (t > 1 && t < 4.0) { target = 1.1; action = 'walk'; }
    else if (t >= 4.0 && t < 4.12) { target = 1.1; action = 'hop'; }
    else if (t >= 4.12 && drv.air >= 0 && t < 4.9) { target = 1.1; action = drv.air > 0 || drv.vy > 0 ? 'hop' : 'land'; }
    else if (t >= 4.9 && t < 6.4) { target = 2.6; action = 'run'; }
    else if (t >= 6.4 && t < 6.8) { target = 0; action = 'walk'; }
    else if (t >= 8.0 && t < 9.2) { action = 'celebrate'; }
    drv.v += clamp(target - drv.v, -10 * dt, 8 * dt);
    if (t >= 4.12 && !drv.launched) { drv.launched = true; drv.vy = 3.4; drv.air = 1e-4; events.emit('cat:hop', {}); }
    let landImpact = st.landImpact || 0;
    if (drv.air > 0) {
      drv.vy -= 11 * dt; drv.air += drv.vy * dt;
      if (drv.air <= 0) { landImpact = Math.abs(drv.vy); drv.air = 0; drv.vy = 0; events.emit('cat:land', { impact: landImpact }); }
    }
    drv.s += drv.v * dt;
    const sm = layout.path.sample(drv.u0 + drv.s / drv.L);
    st.x = sm.x; st.z = sm.z; st.heading = Math.atan2(sm.tx, sm.tz);
    st.y = layout.groundY(sm.x, sm.z) + drv.air; st.vy = drv.vy; st.grounded = drv.air <= 0;
    st.speed = drv.v; st.action = action; st.landImpact = landImpact;
  }

  // test-only camera (?catcam=front|side|close|diorama, or window.__catcam): takes the __setCamera override slot, which camera.js honours
  // The orbit angle avoids props: before each drawn frame (dt = 0 warm-up of __renderAt) the camera->cat line is ray-cast
  // and the first clear angle of a small fan is kept, so no lantern post or trunk hides the cat in a test sheet. The cat
  // is framed in the left third (the HUD panel sits bottom-right). 'off' hands the camera back to camera.js.
  let ownOverride = null, camDA = 0;
  const ray = new THREE.Raycaster(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function blocked(pos, tg) {
    _a.set(tg.x, tg.y, tg.z); _b.set(pos.x, pos.y, pos.z).sub(_a); const d = _b.length();
    ray.set(_a, _b.normalize()); ray.far = d;
    return ray.intersectObjects(scene.children, true).some((h) => {
      let o = h.object; while (o) { if (o === holder) return false; o = o.parent; }
      return h.object.visible && (h.object.isMesh || h.object.isInstancedMesh);
    });
  }
  function placeTestCamera(check = false) {
    const cc = window.__catcam || catcam;      // test tools may switch the view between two screenshots of one frame
    if (cc === 'off') { if (ctx.cameraOverride === ownOverride) ctx.cameraOverride = null; ownOverride = null; return; }
    if (!cc || (ctx.cameraOverride && ctx.cameraOverride !== ownOverride)) return;
    const cam = ctx.camera, p = holder.position;
    const target = { x: p.x, y: p.y + 0.27, z: p.z };
    const view = (da) => {
      if (cc === 'side') { const a = hd - Math.PI / 2 + da; return { x: p.x + Math.sin(a) * 2.3, y: p.y + 0.35, z: p.z + Math.cos(a) * 2.3 }; }
      if (cc === 'front') { const a = hd + da; return { x: p.x + Math.sin(a) * 2.3, y: p.y + 0.55, z: p.z + Math.cos(a) * 2.3 }; }
      if (cc === 'close') { const a = hd + 0.5 + da; return { x: p.x + Math.sin(a) * 2.1, y: p.y + 0.8, z: p.z + Math.cos(a) * 2.1 }; }
      return { x: p.x + 6, y: p.y + 9, z: p.z + 9.2 };       // 'diorama': ~14 m away, 40 degrees down
    };
    if (check && cc !== 'diorama') {
      for (const da of [camDA, 0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) { if (!blocked(view(da), target)) { camDA = da; break; } }
    }
    const pos = view(cc === 'diorama' ? 0 : camDA);
    // frame the cat in the left third: aim at a point to its screen right
    const rx = -(target.z - pos.z), rz = target.x - pos.x, rl = Math.hypot(rx, rz) || 1, off = cc === 'diorama' ? 0 : 0.42;
    const aim = { x: target.x + rx / rl * off, y: target.y, z: target.z + rz / rl * off };
    ownOverride = { pos, target: aim, fov: 30 }; ctx.cameraOverride = ownOverride;
    cam.position.set(pos.x, pos.y, pos.z); cam.lookAt(aim.x, aim.y, aim.z);
    if (cam.fov !== 30) { cam.fov = 30; cam.updateProjectionMatrix(); }
  }

  // test-only lights and paper backdrop when the light module is not there yet (?catdemo=1)
  const testLights = [];
  if (demo && !ctx.modules.lights) {
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x8aa0b8, 1.6), sun = new THREE.DirectionalLight(0xfff0dc, 2.2);
    sun.position.set(4, 8, 5); testLights.push(hemi, sun); scene.add(hemi, sun);
    if (!scene.background) { scene.background = new THREE.Color('#f6f0e2'); testLights.push('bg'); }
  }

  // ---- per frame ---------------------------------------------------------------------------------------------------
  function update(dt) {
    if (demo && !ctx.modules.game) driveDemo(dt);
    if (dt <= 0) { placeTestCamera(true); return; }
    // airborne, debounced (round 6): the controller drops 'grounded' for a moment walking down a slope or off a step;
    // only a real hop (the hop action took off upward) or a real fall (> 0.15 s or > 0.12 m) counts as airborne.
    // Otherwise the paws would tuck and the landing would kick the jelly while just walking (the user's jitter).
    const action = st.action || 'idle';
    const airH = st.y - layout.groundY(st.x, st.z);
    airT = st.grounded === false ? airT + dt : 0;
    if (st.grounded === false && (st.vy || 0) > 0.5 && (action === 'hop' || hopPressedT < 0.4)) hopArmed = true;
    if (action === 'hop') hopPressedT = 0; else hopPressedT += dt;
    const grounded = !(st.grounded === false && (hopArmed || airT > 0.15 || airH > 0.12));
    gF += ((grounded ? 1 : 0) - gF) * (1 - Math.exp(-dt * 20));
    const t = ctx.time.t;

    // motion actually made (drives the gait, never time)
    let dx = st.x - prevX, dz = st.z - prevZ;
    let moved = Math.hypot(dx, dz);
    if (moved > 1.5) { moved = 0; dx = dz = 0; for (const p of paws) { p.mode = 'stance'; p.plant = null; } }   // teleport
    const nv = new THREE.Vector3(dx / dt, (st.y - prevY) / dt, dz / dt);
    acc.lerp(nv.clone().sub(vel).divideScalar(dt), 1 - Math.exp(-dt * 10));
    vel.lerp(nv, 1 - Math.exp(-dt * 18));
    prevX = st.x; prevZ = st.z; prevY = st.y;
    const speed = Math.hypot(vel.x, vel.z);

    // heading eases (critically damped), bank from the yaw rate
    const dh = wrapPi((st.heading ?? hd) - hd);
    hdV += (14 * 14 * dh - 2 * 14 * hdV) * dt; hd += hdV * dt;
    holder.position.set(st.x, st.y, st.z);
    holder.rotation.y = hd;

    // gait
    const runF = smooth(1.8, 2.5, speed);            // game.js: walk 1.5 m/s, run 2.6 m/s
    const stepLen = 0.21 + 0.06 * runF;             // tiny paws: short planted steps (~7 steps/s at a walk)
    const waddle = phase / 2;                       // the body rocks once per two steps (~2.5-3 Hz), not on every paw
    const moving = grounded && moved / dt > 0.08;
    walkF += ((moving ? 1 : 0) - walkF) * (1 - Math.exp(-dt * (moving ? 10 : 6)));
    if (moving) phase += (moved / stepLen) * Math.PI;
    idleT = moving || !grounded ? 0 : idleT + dt;

    // jelly squash = a held pose (anticipation squash, take-off stretch, fall) + a lightly damped spring that rings
    // 3-4 times after a landing (JIGGLE_HZ, also used by audio.js), with the top on its own lagging spring
    const antic = action === 'hop' && grounded;
    let poseT = 0;
    if (antic) poseT = -0.35;                                         // height 0.65, width bulging (volume kept)
    else if (!grounded) { const v = st.vy || 0; poseT = v > 0.4 ? clamp(0.1 + v * 0.07, 0.1, 0.35) : v < -1 ? 0.12 : 0.05; }
    if (celebrateT < 0) sqPose += (poseT - sqPose) * (1 - Math.exp(-dt * (antic ? 45 : grounded ? 30 : 14)));
    if (!grounded) airDur += dt;
    if (grounded && !wasGrounded) {
      // only a real hop, or a real fall (airtime > 0.15 s and impact > 1.5 m/s), is a jelly landing; kicks ADD velocity
      const impact = Math.max(st.landImpact || 0, Math.abs(prevVy));
      if (hopArmed || (airDur > 0.15 && impact > 1.5)) landJelly(impact);
      hopArmed = false; airDur = 0;
    }
    if (!grounded && wasGrounded && hopArmed) {                       // take-off: stretch kick, the top is left behind
      sq.v += 9 * amp; topS.v -= 8.5 * amp; shear[1].v -= 1.0 * amp; jellyKick(); jellyEvT = 0;
      for (const e of ['L', 'R']) armS[e][0].v -= 5;
    }
    prevVy = st.vy || 0; wasGrounded = grounded;

    // celebration (spin-hop) on 'all:lit' or when game.js sets action 'celebrate'
    if (action === 'celebrate' && lastAction !== 'celebrate' && celebrateT < 0) celebrateT = 0;
    lastAction = action;
    let lift = 0, spin = 0;
    if (celebrateT >= 0) {
      celebrateT += dt; const c = celebrateT;
      let ct = 0;                                                      // eased pose targets, never set directly
      if (c < 0.16) ct = -0.32;
      else if (c < 0.74) {
        const f = (c - 0.16) / 0.58; lift = 4 * f * (1 - f) * 0.42 * (reduced ? 0.5 : 1);
        spin = (reduced ? 0 : Math.PI * 2) * smooth(0, 1, f);
        ct = 0.3 * (1 - f) + 0.05 * f;
        if (c - dt < 0.16) { sq.v += 9 * amp; topS.v -= 8.5 * amp; jellyKick(); }
      } else if (c - dt < 0.74) { landJelly(3.5); spin = 0; }
      sqPose += (ct - sqPose) * (1 - Math.exp(-dt * 30));
      if (c > 1.6) celebrateT = -1;
    }
    fx.position.y = lift; fx.rotation.y = spin;

    // ---- idle moods: fidgets while waiting, a settled loaf while asleep, a startle on waking ---------------------
    const mood = moodNow(t);
    if (mood !== moodPrev) {
      if (moodPrev === 'asleep') {                                   // wake: ears up, eyes open, a small stretch jolt
        wakeT = 0; sq.v += 8 * amp; topS.v -= 6 * amp; jellyEvT = 0;
        for (const e of ['L', 'R']) earS[e][0].v -= 7;
      }
      if (mood === 'asleep') { sleeps++; if (moodPrev === 'waiting') minVaried = Math.min(minVaried, actsSet.size); }
      if (mood === 'active') actsSet = new Set();
      moodPrev = mood;
    }
    const still = grounded && celebrateT < 0 && walkF < 0.15;
    sleepF += ((mood === 'asleep' && still ? 1 : 0) - sleepF) * (1 - Math.exp(-dt * (mood === 'asleep' ? 1.6 : 9)));
    asleepT = mood === 'asleep' ? asleepT + dt : 0;
    wakeT += dt; jellyEvT += dt;
    const fid = { yaw: 0, earYaw: 0, roll: 0, earP: 0, tail: 0, tap: 0, tapSide: 'L', sigh: 0, cam: 0 };
    if (act) {
      act.t += dt;
      act.k += ((mood === 'waiting' && still ? 1 : 0) - act.k) * (1 - Math.exp(-dt * 8));   // fades out if the cat moves
      const a = act, e = smooth(0, 0.25, a.t) * (1 - smooth(a.dur - 0.3, a.dur, a.t)) * a.k;
      const u = a.t / a.dur;
      if (a.name === 'lookLR') { fid.yaw = 0.6 * Math.sin(2 * Math.PI * u) * e * a.dir; fid.earYaw = 0.6 * Math.sin(2 * Math.PI * (u - 0.08)) * e * a.dir; }
      else if (a.name === 'lookCam') { fid.cam = e; fid.roll = 0.16 * e * a.dir; fid.earP = -0.15 * e; }
      else if (a.name === 'bounce') {
        for (const tk of a.kicks) if (a.t >= tk && a.t - dt < tk && a.k > 0.5) { sq.v += 6.5 * amp; topS.v -= 5 * amp; jellyEvT = 0; }
      } else if (a.name === 'tap') { fid.tap = e * Math.max(0, Math.sin(2 * Math.PI * 3.5 * a.t)); fid.tapSide = a.dir > 0 ? 'L' : 'R'; }
      else if (a.name === 'swish') fid.tail = 0.9 * e * Math.sin(2 * Math.PI * 1.4 * a.t);
      else if (a.name === 'sigh') { fid.sigh = 0.05 * Math.sin(2 * Math.PI * u) * e; fid.earP = 0.3 * Math.max(0, -Math.sin(2 * Math.PI * u)) * e; }
      if (a.t >= a.dur || (a.k < 0.01 && a.t > 0.3)) { act = null; fidgetGap = (2.5 + 2.5 * ctx.rng()) / idleScale; }
    } else if (mood === 'waiting' && still) {
      fidgetGap -= dt;
      if (fidgetGap <= 0) {
        const pool = FIDGETS.filter((n) => n !== lastAct);
        const name = pool[Math.floor(ctx.rng() * pool.length) % pool.length];
        if (name === lastAct) actRepeats++;
        const dur = { lookLR: 1.8, lookCam: 1.6, bounce: 1.1, tap: 1.4, swish: 1.6, sigh: 1.8 }[name];
        act = { name, t: 0, dur, k: 1, dir: ctx.rng() < 0.5 ? -1 : 1, kicks: ctx.rng() < 0.5 ? [0.08] : [0.08, 0.5] };
        lastAct = name; actsSet.add(name);
      }
    }
    const shake = wakeT < 0.6 ? 0.14 * Math.sin(2 * Math.PI * 7 * wakeT) * Math.exp(-wakeT * 7) : 0;
    CAT_U.uCatSleep.value = mood === 'asleep' && sleepF > 0.5 ? 1 : 0;
    zzz.visible = mood === 'asleep';                                 // hidden at once when not asleep
    if (asleepT > 2.5) { asleepFrames++; if (!(sleepF > 0.95 && CAT_U.uCatSleep.value === 1 && walkF < 0.05)) asleepBad++; }

    // per-step bob: squash at each contact, bounce mid-step
    const stepWave = Math.cos(2 * waddle);                 // +1 at the contacts of one pair
    const breath = (1 - walkF) * gF * (1 - sleepF) * 0.012 * Math.sin(t * 2 * Math.PI * 0.35)
      + sleepF * (-0.1 + 0.03 * Math.sin(t * 2 * Math.PI * 0.25)) + fid.sigh;   // asleep: a low loaf breathing at 0.25 Hz
    const s = springStep(sq, 0, dt) + sqPose;
    // walk / run (Khitruk cut-out gait): a gentle squash at each contact as a smooth function of the step phase
    let sy = 1 + amp * (s - 0.022 * walkF * (0.6 + 0.4 * runF) * (stepWave * 0.5 + 0.5) ** 2) + breath;
    sy = clamp(sy, 0.55, 1.45);
    const topW = clamp(springStep(topS, 0, dt), -0.42, 0.42);       // < 0: the top squashes over the base
    if (sinceLand >= 0) {                 // measured: peak of the top's lag and visible wobbles (|x| > 0.04) per landing
      sinceLand += dt;
      if (sinceLand < 1.2) {
        topPeak = Math.max(topPeak, Math.abs(topW));
        const sg = topW > 0.04 ? 1 : topW < -0.04 ? -1 : 0;
        if (sg && sg !== topSign) { if (topSign) topWobbles += 0.5; topSign = sg; }
      }
    }
    const sxz = 1 / Math.sqrt(sy);
    squash.scale.set(sxz, sy, sxz);
    const drift = Math.abs(squash.scale.x * squash.scale.y * squash.scale.z - 1);
    recentDrift.push(drift); if (recentDrift.length > 240) recentDrift.shift();
    maxDriftNow = Math.max(...recentDrift);

    // body: waddle roll and twist, bounce, lean (rocks back on stop), bank into turns, idle look-around
    const roll = amp * walkF * (0.12 + 0.04 * runF) * Math.sin(waddle);
    const twist = walkF * 0.07 * Math.sin(waddle);
    const bounce = amp * walkF * (0.03 + 0.025 * runF) * Math.sin(waddle) ** 2;   // soft bob, no cusp
    const leanTarget = (grounded ? 1 : 0.4) * (0.07 * clamp(speed / 3.4, 0, 1) + clamp(acc.dot(new THREE.Vector3(Math.sin(hd), 0, Math.cos(hd))) * 0.02, -0.12, 0.12));
    const leanX = 0.35 * springStep(lean, leanTarget, dt);       // most of the lean goes into the jelly shear
    const bank = clamp(-hdV * speed * 0.05, -0.22, 0.22) * amp;
    // idle > 1.5 s: turn the body a little toward the camera so the face shows, with an occasional glance aside
    lookTimer -= dt;
    if (lookTimer <= 0) { lookTimer = 2.5 + ctx.rng() * 3; lookTarget = ctx.rng() < 0.35 ? (ctx.rng() - 0.5) * 0.7 : 0; }
    const camA = Math.atan2(ctx.camera.position.x - st.x, ctx.camera.position.z - st.z);
    const toCam = clamp(wrapPi(camA - hd), -1.1, 1.1) * 0.85;
    const lookGoal = sleepF > 0.5 ? 0 : idleT > 1.5 && celebrateT < 0 ? toCam + lookTarget * (1 - fid.cam) : 0;
    const lookY = springStep(look, lookGoal, dt);
    poseBone(bones.body, leanX + 0.12 * sleepF, twist + lookY + fid.yaw, roll + bank + fid.roll + shake, offTo.set(0, bounce, 0));

    // body vertical motion feeds ears and tail
    const bodyY = st.y + bounce + lift;
    const vy = (bodyY - prevBodyY) / dt; prevBodyY = bodyY;
    bodyAy += ((vy - bodyVy) / dt - bodyAy) * (1 - Math.exp(-dt * 12)); bodyVy = vy;
    const ay = clamp(bodyAy, -40, 40);
    const fwdA = acc.x * Math.sin(hd) + acc.z * Math.cos(hd), sideA = acc.x * Math.cos(hd) - acc.z * Math.sin(hd);

    // ears: springs (pitch back on lifts, flop on landings) + occasional flicks while idle
    flickTimer -= dt;
    if (flickTimer <= 0 && walkF < 0.2 && sleepF < 0.3) { flickTimer = 1.8 + ctx.rng() * 3.5; const e = ctx.rng() < 0.5 ? 'L' : 'R'; earS[e][1].v += (e === 'L' ? -1 : 1) * 7; }
    for (const e of ['L', 'R']) {
      const sgn = e === 'L' ? 1 : -1;
      // hop jelly only (springs); the walk part is a rigid swing on the step phase (no per-step kicks)
      const p = springStep(earS[e][0], clamp(sq.v * 0.03 + topS.v * 0.04 - shear[1].x * 3.0, -0.9, 0.9) * amp, dt);
      const rr = -shear[0].x * 4.0 * sgn + clamp(-topS.x * 1.6, -0.5, 0.5) * sgn;   // trail the top's slide; splay as it squashes
      const r = springStep(earS[e][1], rr * amp, dt);
      const wp = amp * walkF * (0.1 + 0.06 * runF) * Math.sin(2 * waddle - 0.6);       // nod with the bob, a beat behind
      const wr = amp * walkF * 0.12 * Math.sin(waddle - 0.5) * sgn;                    // swing with the sway
      // idle: ears follow a look a beat later, droop while asleep, perk on waking (spring kick)
      poseBone(ear[e], p + wp + 0.45 * sleepF + fid.earP, 0, r + wr + sgn * 0.3 * sleepF + 0.35 * fid.earYaw);
    }
    // tail: chain of springs; each segment follows the one before (follow-through), plus a lazy idle sway
    const swayDrive = clamp(sideA * 0.04, -0.6, 0.6) + walkF * 0.28 * Math.sin(waddle + 0.8) + (1 - walkF) * (1 - sleepF) * 0.15 * Math.sin(t * 1.4)
      + fid.tail + 1.1 * sleepF;                                      // swish while waiting, wrapped round while asleep
    const liftDrive = clamp(-sq.v * 0.04, -0.8, 0.8) + walkF * 0.12 * Math.sin(2 * waddle - 1.2) - 0.1 * clamp(fwdA * 0.05, -1, 1) - 0.35 * sleepF;
    let prevSway = swayDrive, prevLift = liftDrive;
    for (let i = 0; i < 3; i++) {
      const sw = springStep(tailS[i][0], prevSway * (i ? 0.85 : 1) * amp, dt);
      const li = springStep(tailS[i][1], prevLift * (i ? 0.8 : 1) * amp, dt);
      poseBone(tailB[i], li, sw, 0);
      prevSway = sw; prevLift = li;
    }

    // jelly: shear springs (the top lags the base: accelerating pushes it back, stopping and landing throw it forward,
    // each waddle sways it), the top's own squash lag and a spread base after landings, a girth ripple travelling up
    const airborne = !grounded || lift > 0.01;
    // round 6: the ringing shear springs only carry hop kicks (target 0); walking adds a smooth sway on the phase and a
    // well-damped lean from the acceleration (no 6.5 Hz ringing fed by gait noise)
    const lx = springStep(leanS[0], amp * clamp(-sideA * 0.015, -0.06, 0.06), dt), lz = springStep(leanS[1], amp * clamp(-fwdA * 0.015, -0.07, 0.07), dt);
    const shx = clamp(springStep(shear[0], 0, dt) + lx + amp * 0.022 * walkF * Math.sin(waddle - 0.4), -0.14, 0.14);
    const shz = clamp(springStep(shear[1], 0, dt) + lz, -0.12, 0.12);
    { const fIn = ripIn * (1 - Math.exp(-dt * 40)); ripA += fIn; ripIn -= fIn; }
    ripA *= Math.exp(-3.0 * dt); ripPh += dt * 2 * Math.PI * JIGGLE_HZ;
    jellyU.value.set(shx, shz, ripA, ripPh);
    // pose jerk (round 6): per-frame change of the squash and the shear, scaled to a 60 fps frame, split into walking
    // frames (no hop / celebration / landing ring within 1.5 s) and hop frames
    if (prevSy !== null && dt < 0.1 && moved < 1.5) {
      const k60 = 1 / (60 * dt), dS = Math.abs(sy - prevSy) * k60, dH = Math.hypot(shx - prevSh[0], shz - prevSh[1]) * k60;
      const walking = hopPressedT > 1.5 && celebrateT < 0 && grounded && !(sinceLand >= 0 && sinceLand < 1.5) && jellyEvT > 1.5;
      const J = walking ? jerk.walk : jerk.hop;
      J.sy = Math.max(J.sy, dS); J.sh = Math.max(J.sh, dH); if (walking) jerk.walkFrames++;
    }
    prevSy = sy; prevSh[0] = shx; prevSh[1] = shz;
    jelly2U.value.set(amp * topW, amp * clamp(-(sq.x + Math.min(0, sqPose)) * 0.35, 0, 0.16), 0, 0);
    jellyMax = Math.max(jellyMax * Math.exp(-dt), Math.hypot(shx, shz));
    if (whiskers) whiskers.position.set(shx * 0.21, 0, shz * 0.21).applyQuaternion(rest.get(bones.body).Wi);

    // arms: springs toward a pose per state (swing alternately when walking, pressed down in the anticipation, flung
    // up in the air and in the celebration); the springs give the overshoot and follow-through
    syLag += (sy - syLag) * (1 - Math.exp(-dt / 0.05));
    for (const e of ['L', 'R']) {      // nubs point forward-down; swing about X (negative = up in front), raise = outward
      const sgn = e === 'L' ? 1 : -1;
      // round 6: the walk swing is a rigid cut-out swing on the step phase (added directly, splayed out so it reads
      // from behind); the springs only carry the hop poses (pressed down, flung up and out) and the jelly flop
      const walkSw = amp * walkF * (1.0 + 0.2 * runF) * Math.sin(waddle) * sgn, walkRaise = 0.32 * walkF;
      let sw = 0, raise = 0.1 + 0.04 * Math.sin(t * 2.2);
      if (antic) { sw = 0.45; raise = -0.1; }                         // pressed down and back
      else if (airborne) { const v = st.vy || 0; sw = v > 0 ? -1.9 : -1.1; raise = v > 0 ? 0.85 : 0.6; }   // flung up and out
      if (celebrateT >= 0.1) { sw = -1.5 + 0.35 * Math.sin(t * 15 + sgn); raise = 0.6; }
      sw += 0.5 * sleepF - (fid.tapSide === e ? 0.5 * fid.tap : 0); raise -= 0.18 * sleepF;   // tucked asleep; impatient tap
      sw -= amp * clamp((syLag - 1 + 0.022 * walkF) * 3.5 * (1 - 0.7 * walkF) + topS.x * 2.5, -1.4, 1.4);   // jelly flop (hop)
      const a = springStep(armS[e][0], sw * amp, dt), r = springStep(armS[e][1], raise * (reduced ? 0.7 : 1), dt);
      poseBone(armB[e], a + walkSw, 0, sgn * (r + walkRaise), armInset[e]);   // walkF fades both out smoothly in the air
    }

    // paws (they tuck while airborne, including the celebration spin-hop)
    holder.updateMatrixWorld(true);
    const pawAir = !grounded || lift > 0.01;
    if (pawAir && !prevPawAir) for (const p of paws) { if (p.plant) endContact(p); p.mode = 'air'; }
    if (!pawAir && prevPawAir) for (const p of paws) { p.mode = 'stance'; p.plant = null; p.gait = false; }
    prevPawAir = pawAir;
    const pair = ((Math.floor(phase / Math.PI) % 2) + 2) % 2;   // the pair that swings now
    const f = phase / Math.PI - Math.floor(phase / Math.PI);
    const liftH = 0.03 + 0.025 * runF;
    let landedPair = -1;
    const tmp2 = new THREE.Vector2(), w3 = new THREE.Vector3();
    for (const p of paws) {
      if (!p.bone && modelLoaded) continue;
      if (p.mode === 'air') {
        p.off.lerp(tmp2.set(0, 0), 1 - Math.exp(-dt * 12)); p.lift += (0.025 - p.lift) * (1 - Math.exp(-dt * 12));
      } else if (moving && PAIR[p.name] === pair) {
        if (p.mode !== 'swing' || !p.gait) { p.mode = 'swing'; p.gait = true; p.from.copy(p.off); p.f0 = Math.min(f, 0.9); if (p.plant) endContact(p); }
        const k = smooth(0, 1, (f - p.f0) / (1 - p.f0));
        p.off.set(p.from.x * (1 - k), p.from.y + (stepLen * 0.5 - p.from.y) * k);
        p.lift = 4 * k * (1 - k) * liftH * amp + 0.002;
      } else if (p.mode === 'swing' && p.gait && (!moving || PAIR[p.name] !== pair)) {
        if (moving) { p.off.set(0, stepLen * 0.5); landedPair = PAIR[p.name]; }
        plant(p);
      } else if (p.mode === 'swing') {             // shuffle step while standing
        p.t += dt; const k = smooth(0, 1, p.t / p.dur);
        p.off.copy(p.from).multiplyScalar(1 - k); p.lift = 4 * k * (1 - k) * 0.02;
        if (p.t >= p.dur) plant(p);
      } else {                                      // stance: hold the planted world position
        if (!p.plant) plant(p);
        toModel(p.plant.x, p.plant.y, tmp2).sub(p.rest);
        p.off.copy(tmp2); p.lift = 0;
        // a planted paw that the body has turned or slid away from steps again (a quick re-step) instead of being
        // dragged: round 1 clamped it at the reach and it slid 0.1 m on turns / slopes
        const reach = stepLen * 0.6 + 0.03;
        const restep = tmp2.length() > reach || (!moving && idleT > 0.15 && p.off.length() > 0.03 && !paws.some((q) => q.mode === 'swing'));
        if (restep) { endContact(p); p.mode = 'swing'; p.gait = false; p.from.copy(p.off); p.t = 0; p.dur = moving ? 0.09 : 0.13; }
      }
      const tapL = fid.tap > 0 && p.name === (fid.tapSide === 'L' ? 'paw.FL' : 'paw.FR') ? 0.022 * fid.tap : 0;
      if (p.bone) poseBone(p.bone, 0, 0, 0, offTo.set(p.off.x, p.lift + tapL, p.off.y));
    }
    if (landedPair >= 0) {
      stepCount++;
      events.emit('cat:step', { foot: landedPair ? 'R' : 'L', surface: layout.surfaceAt(st.x, st.z), speed });
    }
    // measure slide of planted paws from the bones actually drawn
    holder.updateMatrixWorld(true);
    for (const p of paws) {
      if (p.mode !== 'stance' || !p.plant || !p.counted) continue;
      if (p.bone) p.bone.getWorldPosition(w3); else pawWorld(p, w3);
      p.slide = Math.max(p.slide, Math.hypot(w3.x - p.plant.x, w3.z - p.plant.y));
    }
    updateReadability(t);
    if (++innerFrame % 6 === 0) measureInner();
    if (zzz.visible) {
      zzz.position.set(st.x, st.y + 0.6 * squash.scale.y, st.z);
      const night = ctx.paint?.uniforms?.uNight?.value || 0;
      zzz.material.uniforms.uCol.value.copy(zzzDay).lerp(zzzNight, night);
      zzz.material.uniforms.uHalo.value.copy(haloDay).lerp(haloNight, night);
      zzz.material.uniforms.uT.value += dt;
      zzz.material.uniforms.uShow.value = clamp(zzz.material.uniforms.uShow.value + dt / 0.5, 0, 1);
    } else zzz.material.uniforms.uShow.value = 0;
    // drawn state vs the mood read again from the source: letters shown <=> asleep
    { const want = moodNow(t) === 'asleep'; if (zzz.visible !== want || (!want && zzz.material.uniforms.uShow.value > 0)) zzzWrong++; }
    placeTestCamera();
  }
  // outline width (thinner up close), boil, night pigment of the cream band; contact shadow on the ground under the cat
  const creamDay = new THREE.Color(COLORS.outlineCream), creamNight = new THREE.Color('#d8cfe2');
  const upV = new THREE.Vector3(0, 1, 0), gN = new THREE.Vector3(), qN = new THREE.Quaternion(), qH = new THREE.Quaternion();
  function updateReadability(t) {
    const d = ctx.camera.position.distanceTo(holder.position);
    HULL_UNIFORMS.uOutNear.value = clamp(d / 9, 0.45, 1);
    HULL_UNIFORMS.uOutBoil.value = Math.floor(t * 8) % 16;
    const night = ctx.paint?.uniforms?.uNight?.value || 0;
    hullCream.userData.outColor.value.copy(creamDay).lerp(creamNight, night);
    const gy = layout.groundY(st.x, st.z), e = 0.2;
    const gx = (layout.groundY(st.x + e, st.z) - layout.groundY(st.x - e, st.z)) / (2 * e);
    const gz = (layout.groundY(st.x, st.z + e) - layout.groundY(st.x, st.z - e)) / (2 * e);
    gN.set(-gx, 1, -gz).normalize();
    contact.quaternion.copy(qN.setFromUnitVectors(upV, gN)).multiply(qH.setFromAxisAngle(upV, hd));
    const h = Math.max(0, st.y + fx.position.y - gy);
    const k = clamp(1 - h / 1.1, 0, 1);
    contact.position.set(st.x, gy + 0.014, st.z);
    contact.scale.set(squash.scale.x * (0.55 + 0.45 * k), 1, squash.scale.z * (0.55 + 0.45 * k));
    contact.material.uniforms.uAlpha.value = 0.62 * k * k;
    contactInfo = { alpha: +(0.62 * k * k).toFixed(3), lift: +h.toFixed(3) };
  }
  let contactInfo = {};
  let prevSy = null; const prevSh = [0, 0], jerk = { walk: { sy: 0, sh: 0 }, hop: { sy: 0, sh: 0 }, walkFrames: 0 };
  let landSide = 1, syLag = 1, hopArmed = false, hopPressedT = 9, airDur = 0, gF = 1, kicksWalking = 0, jellyLandings = 0;
  function moodNow(t) {
    if (typeof st.mood === 'string') return st.mood;
    const tm = params.get('catmood');
    if (tm === 'seq') return t < 1 ? 'active' : t < 7 ? 'waiting' : t < 11 ? 'asleep' : 'active';
    return tm === 'waiting' || tm === 'asleep' ? tm : 'active';
  }
  function jellyKick() { if (hopPressedT > 1.5 && celebrateT < 0) kicksWalking++; }   // a kick with no hop / celebration
  function landJelly(impact) {          // landing: base squashes now (height ~0.6), the top catches up later, it rings
    const k = clamp(0.3 + impact * 0.04, 0.36, 0.44) * amp;
    // round 6: velocity kicks added to whatever is ringing (no reset of x or v, no hold): no snap
    sq.v -= k * 52; jellyKick(); jellyLandings++; jellyEvT = 0;
    topS.v -= (9 + impact * 0.9) * amp;                            // the top keeps falling after the base has stopped
    topPeak = 0; topWobbles = 0; topSign = 0; sinceLand = 0;
    for (const e of ['L', 'R']) { earS[e][0].v -= impact * 1.5; armS[e][0].v += 7; armS[e][1].v += 5; }
    ripIn += clamp(impact * 0.012, 0.025, 0.06) * amp;            // fed in over ~0.05 s (no amplitude step)
    const lv = Math.hypot(vel.x, vel.z);
    shear[0].v += (landSide = -landSide) * 3.3 * amp;               // sideways ripple, alternating per landing
    shear[1].v += clamp(0.8 + lv * 0.8, 0, 2.0) * amp;
  }
  function plant(p) {
    p.mode = 'stance'; p.gait = false; p.lift = 0;
    const w = pawWorld(p, new THREE.Vector3());
    p.plant = new THREE.Vector2(w.x, w.z); p.slide = 0; p.counted = walkF > 0.5;   // world (x, z) stored as (x, y)
  }
  function endContact(p) {
    if (p.counted) { recentSlides.push(p.slide); if (recentSlides.length > 60) recentSlides.shift(); }
    p.plant = null; p.counted = false;
  }

  function check() {
    const slide = recentSlides.length ? Math.max(...recentSlides) : 0;
    return {
      invariants: [
        { name: 'catVolumeDrift', ok: maxDriftNow <= 0.1, value: +maxDriftNow.toFixed(4) },
        { name: 'catFootSlide', ok: slide <= 0.05, value: +slide.toFixed(4) },
        { name: 'catModelLoaded', ok: modelLoaded, value: modelLoaded },
        // round 6 (user: the cat jitters). Limits from the motion's own peaks, per 60 fps frame: walking, the contact
        // squash changes sy by <= ~0.011; the shear moves <= ~0.006 from the sway + <= ~0.009 from the lean spring
        // (step of 0.12 at 2 Hz, critically damped: 0.12*12.6/e per s), so 0.03 / 0.02 catch any snap; the hop's landing kick peaks at 0.44*52/60 = 0.38 (sy) and 3.3/60 = 0.055 m (shear): limits 0.45 / 0.08.
        { name: 'catPoseJerk', ok: jerk.walk.sy <= 0.03 && jerk.walk.sh <= 0.02 && jerk.hop.sy <= 0.45 && jerk.hop.sh <= 0.08,
          value: { walkSy: +jerk.walk.sy.toFixed(4), walkShear: +jerk.walk.sh.toFixed(4), hopSy: +jerk.hop.sy.toFixed(3), hopShear: +jerk.hop.sh.toFixed(3) } },
        { name: 'catJellyKicksWhileWalking', ok: kicksWalking === 0, value: kicksWalking },
        // idle (round 6)
        { name: 'catIdleActsVaried', ok: (sleeps === 0 || minVaried >= 3) && actRepeats === 0, value: { distinctBeforeSleep: minVaried === Infinity ? null : minVaried, now: actsSet.size, sleeps, repeats: actRepeats } },
        { name: 'zzzOnlyWhenAsleep', ok: zzzWrong === 0, value: { wrongFrames: zzzWrong, visible: zzz.visible, mood: moodPrev } },
        { name: 'catAsleepPose', ok: asleepBad === 0, value: { asleepFrames, unsettled: asleepBad, sleepF: +sleepF.toFixed(2), eyesClosed: CAT_U.uCatSleep.value } },
        // inner parts (arm bases) must stay inside the coat: max distance out of the ball over the run
        { name: 'catInnerPenetration', ok: innerVerts.length > 0 && innerOutMax <= 0.006, value: { maxOut: +innerOutMax.toFixed(4), innerVerts: innerVerts.length } },
        // jelly: after a landing the top must lag (peak extra squash >= 0.15) and ring at least 2 visible wobbles
        { name: 'catJellyLag', ok: sinceLand < 0 || sinceLand < 1.2 || (topPeak >= 0.15 && topWobbles >= 2), value: +topPeak.toFixed(3) },
      ],
      info: { mood: moodPrev, act: act?.name || null, acts: [...actsSet], innerOut: +innerOut.toFixed(4), jellyLandings, walkFrames: jerk.walkFrames, jellyTop: +jelly2U.value.x.toFixed(3), jellyTopPeak: +topPeak.toFixed(3), jellyWobbles: topWobbles, sinceLand: +sinceLand.toFixed(2), contact: contactInfo, outlines: hulls.length, triangles, steps: stepCount, jellyShear: +jellyMax.toFixed(3), ripple: +ripA.toFixed(3), arms: !!(armB.L && armB.R), contacts: recentSlides.length, action: st.action, squash: +squash.scale.y.toFixed(3), heading: +wrapPi(hd).toFixed(3), demo: demo && !ctx.modules.game },
    };
  }

  function dispose() {
    unsub?.();
    scene.remove(holder); scene.remove(contact); contact.geometry.dispose(); scene.remove(zzz); zzz.geometry.dispose(); zzz.material.uniforms.uTex.value.dispose();
    if (window.__catDebug) delete window.__catDebug;
    for (const l of testLights) { if (l === 'bg') scene.background = null; else scene.remove(l); }
    holder.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const m of materials) m.dispose();
  }

  const debug = () => ({ slides: recentSlides.slice(-8), paws: paws.map((p) => ({ n: p.name, mode: p.mode, off: p.off.toArray(), lift: p.lift, plant: p.plant?.toArray(), slide: p.slide, hasBone: !!p.bone })) });
  return { update, check, dispose, debug, object: holder };
}
