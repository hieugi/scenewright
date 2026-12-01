// The castaway sitting on a driftwood log by the fire, back to the camera. Built in code at load (person-sdf.js: signed
// distance fields -> surface nets -> three skinned meshes sharing one skeleton), lit by the scene like everything else
// (sun, moon, sky, fire light, shadows, fog). Light motion, all a pure function of (t, current time-and-weather state),
// so __renderAt(t) is deterministic:
//   - breathing (chest and shoulders), small weight shifts;
//   - looking around (sea, horizon, fire) in held glances with eased turns, neck 40 % / head 60 %;
//   - warming the hands at the fire while it burns: arms leave the knees on an arc (two-bone IK), palms to the flames,
//     fingers open, a slow rub;
//   - rain and storm: hunched, head down, arms tight, a light shiver; wind flutters the shirt and hair (vertex shader).
import * as THREE from 'three';
import { CAM, PERSON, FIRE } from './config.js';
import { buildPersonData, HAND_FRAMES, JOINTS } from './person-sdf.js';

// ---- start building the meshes as soon as this module is imported (in a worker; main thread as a fallback).
// Resolution by quality level (the person is ~58 px tall in the main framing) and finer for the close-up views.
const QS = new URLSearchParams(location.search);
const Q0 = (QS.get('q') && QS.get('q') !== 'auto') ? QS.get('q') : 'med';
const CLOSE = /person|fire/.test(QS.get('view') || '');
const RES = CLOSE ? { hBody: 0.006, hArm: 0.0042 }
  : ({ low: { hBody: 0.0135, hArm: 0.009 }, med: { hBody: 0.0115, hArm: 0.0078 } }[Q0] || { hBody: 0.0095, hArm: 0.0065 });
const t0Job = performance.now();
const JOB = new Promise((resolve) => {
  try {
    const w = new Worker(new URL('./person-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { w.terminate(); resolve(e.data.ok ? { data: e.data.data, where: 'worker' } : { error: e.data.error }); };
    w.onerror = (e) => { w.terminate(); resolve({ error: 'worker: ' + (e.message || e) }); };
    w.postMessage(RES);
  } catch (e) { resolve({ error: 'worker: ' + e }); }
});

function buildLog(G, toLocalY) {
  // Driftwood log along the person's X axis, contact area x -0.20…0.18, z -0.31…-0.07; top surface at 0.128 m.
  // Round 4 (critic: "a box-like slab with flat ends, floating at night"): the ends close into rounded, split broken
  // ends instead of an open tube, and the lower half settles into the sand under it (the beach slopes toward the
  // camera, so the camera-side underside used to hang in the air).
  const L = 1.75, segs = 34, rad = 18;
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs, x = -0.95 + u * L;
    const endK = Math.min(u, 1 - u) * L;                                 // metres from the nearest end
    const cap = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, 1 - endK / 0.07), 2)));   // rounded end over 7 cm
    const r0 = 0.142 * (1 - 0.18 * u) * (1 + 0.04 * Math.sin(u * 17));
    const yc = 0.128 - r0 + 0.015 * Math.sin(u * 3.1) - 0.04 * u, zc = -0.19 + 0.06 * Math.sin(u * 2.3 + 0.5);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      const split = endK < 0.09 ? 1 - 0.25 * Math.max(0, Math.sin(a * 5 + u * 40)) * (1 - endK / 0.09) : 1; // splintered end
      const rr = r0 * cap * split * (1 + 0.05 * Math.sin(a * 3 + u * 9));
      let y = yc + Math.sin(a) * rr; const z = zc + Math.cos(a) * rr;
      if (Math.sin(a) < 0 && toLocalY) { const ground = toLocalY(x, z) - 0.025; if (y > ground) y = ground + (y - ground) * 0.25; }
      pos.push(x, y, z);
      const g = (0.30 + 0.06 * Math.sin(a * 5 + u * 40) - 0.05 * Math.max(0, -Math.sin(a))) * (endK < 0.07 ? 0.8 : 1);
      col.push(g * 0.92, g * 0.88, g * 0.80);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, b = a + rad + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  // weathered driftwood: silver grey, split along the grain; darker and glossier when wet
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const U = G.uniforms;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = U.uNoise; sh.uniforms.uWet = U.uWet; sh.uniforms.uClay = U.uClay;
    sh.vertexShader = 'varying vec3 vLp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLp = position;');
    sh.fragmentShader = 'uniform sampler2D uNoise; uniform float uWet, uClay; varying vec3 vLp;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float gr = texture(uNoise, vec2(vLp.x*0.6, atan(vLp.y, vLp.z + 0.19)*0.35)).g;
  float crack = smoothstep(0.62, 0.7, texture(uNoise, vec2(vLp.x*0.25, atan(vLp.y, vLp.z + 0.19)*0.9)).b);
  diffuseColor.rgb *= (0.85 + 0.3*gr)*(1. - 0.55*crack)*mix(1., 0.55, uWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.35, uWet*(1.-uClay));');
  };
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// one material for the three parts: vertex colour (linear, AO baked), per-vertex roughness, wetness, wind flutter
function personMaterial(G) {
  const U = G.uniforms;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: U.uTime, uWind: U.uWind, uWindT: U.uWindT, uGust: U.uGust, uWet: U.uWet, uClay: U.uClay });
    sh.vertexShader = 'attribute float aRough, aMat, aFlut; uniform float uTime, uWind, uWindT, uGust; varying float vRough, vMat;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vRough = aRough; vMat = aMat;
  // wind flutter of loose cloth and hair: small ripples along the normal, phase integrated over the wind (uWindT)
  float wk = uWind*uWind*(0.6 + 0.6*uGust);
  float ph = uTime*7.0 + uWindT*9.0 + position.y*38.0 + position.x*22.0 + position.z*17.0;
  transformed += objectNormal*aFlut*wk*(0.0045*sin(ph) + 0.0025*sin(ph*2.3 + 1.7));`);
    sh.vertexShader = sh.vertexShader.replace('varying float vRough, vMat;', 'varying float vRough, vMat; varying vec3 vLp;').replace('vRough = aRough; vMat = aMat;', 'vRough = aRough; vMat = aMat; vLp = position;');
    sh.uniforms.uNoise = U.uNoise;
    sh.fragmentShader = `uniform float uWet, uClay; uniform sampler2D uNoise; varying float vRough, vMat; varying vec3 vLp;
// small relief by material, as a height field in rest-pose metres; faded out where it gets smaller than a pixel
float clothH(vec3 p, float m, float px){
  vec3 q = p*vec3(1.);
  float h = 0.;
  if (m > 2.5) {          // hair: strands running down and back
    float f = 1. - smoothstep(0.0008, 0.002, px);
    h = texture(uNoise, vec2(p.x*9. + p.z*6., p.y*1.2)).g*0.6*f + texture(uNoise, vec2(p.x*3., p.z*3. + p.y*2.)).r*0.4;
  } else if (m > 0.5) {   // cotton / canvas: soft crumples, then a fine weave where it is big enough on screen
    float f = 1. - smoothstep(0.0015, 0.004, px);
    h = texture(uNoise, q.xy*1.7 + q.z*0.9).r*0.7 + texture(uNoise, q.zy*4.3 + q.x).g*0.3*f;
  } else {                // skin: pores and creases, very faint
    float f = 1. - smoothstep(0.0006, 0.0015, px);
    h = texture(uNoise, q.xy*6. + q.z*3.).a*f;
  }
  return h;
}
` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  // wet: cloth and hair darken a lot (water fills the fibres), skin a little
  float wetDark = vMat < 0.5 ? 0.85 : (vMat > 2.5 ? 0.6 : 0.55);
  diffuseColor.rgb *= mix(1., wetDark, uWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float px = length(fwidth(vLp));
    float H = clothH(vLp, vMat, px);
    float k = vMat > 2.5 ? 0.0035 : (vMat > 0.5 ? 0.0045 : 0.0012);
    vec3 pos = -vViewPosition, dpx = dFdx(pos), dpy = dFdy(pos);
    float dhx = dFdx(H)*k, dhy = dFdy(H)*k;
    vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
    vec3 gb = sign(det)*(dhx*r1 + dhy*r2);
    if (abs(det) > 1e-12) normal = normalize(abs(det)*normal - gb);
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(vRough, vMat < 0.5 ? 0.32 : 0.55, uWet*(1. - uClay));
  roughnessFactor = mix(roughnessFactor, 0.8, uClay);`);
  };
  mat.customProgramCacheKey = () => 'castaway';
  return mat;
}

// ---------- small math (L frame of the person group; bones have identity rest rotations, so L = character space)
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const h1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function frameQuat(a, b) {       // rotation whose columns are the orthonormal frame built from (a, b)
  const x = a.clone().normalize(), z = new THREE.Vector3().crossVectors(x, b).normalize(), y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
// rotation that maps the rest frame (a0, b0) onto (a1, b1)
function mapFrames(a0, b0, a1, b1) { return frameQuat(a1, b1).multiply(frameQuat(a0, b0).invert()); }

export async function build(G) {
  const y0 = G.heightAt(PERSON.x, PERSON.z);
  const group = new THREE.Group();
  group.position.set(PERSON.x, y0, PERSON.z);
  group.rotation.y = Math.atan2(PERSON.x - CAM.pos[0], PERSON.z - CAM.pos[2]);
  group.name = 'person';
  G.scene.add(group);
  group.updateMatrixWorld(true);
  const wTmp = new THREE.Vector3();
  const log = buildLog(G, (x, z) => { wTmp.set(x, 0, z).applyMatrix4(group.matrixWorld); return G.heightAt(wTmp.x, wTmp.z) - y0; });
  group.add(log);
  const toW = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(group.matrixWorld);
  for (const [x, z, r, k] of [[-0.6, -0.19, 0.35, 0.25], [0, -0.19, 0.4, 0.35], [0.5, -0.19, 0.3, 0.25], [0, 0.15, 0.35, 0.2]]) {
    const w = toW(x, z); G.aoSpots.push({ x: w.x, z: w.z, r, k });
  }
  { const cs = (G.colliders || (G.colliders = [])); cs.push({ name: 'person', group: 'seat', x: PERSON.x, z: PERSON.z, r: 0.45 });
    for (const lx of [-0.8, 0, 0.75]) { const w = toW(lx, -0.19); cs.push({ name: 'log', group: 'seat', x: w.x, z: w.z, r: 0.35 }); } }

  // ---- mesh data: finer for the close-up views, coarser for the main framing (person ~58 px tall)
  let job = await JOB, data;
  if (job.data) data = job.data;
  else { G.report('person worker (built on the main thread instead)', job.error); data = buildPersonData(RES); job = { where: 'main' }; }
  G.personStats = { ...data.stats, where: job.where, waitedMs: Math.round(performance.now() - t0Job) };

  // ---- skeleton
  const bi = Object.fromEntries(data.bones.map((b, i) => [b.name, i]));
  const bones = data.bones.map((b) => { const bone = new THREE.Bone(); bone.name = b.name; return bone; });
  data.bones.forEach((b, i) => {
    const pp = b.parent ? data.bones[bi[b.parent]].pos : [0, 0, 0];
    bones[i].position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]);
    if (b.parent) bones[bi[b.parent]].add(bones[i]);
  });
  group.add(bones[0]);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const mat = personMaterial(G);
  const meshes = [];
  for (const m of data.meshes) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(m.color, 3));
    geo.setAttribute('aRough', new THREE.BufferAttribute(m.rough, 1));
    geo.setAttribute('aMat', new THREE.BufferAttribute(m.mat, 1));
    geo.setAttribute('aFlut', new THREE.BufferAttribute(m.flutter, 1));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
    geo.setIndex(new THREE.BufferAttribute(m.index, 1));
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = 'castaway-' + m.name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    mesh.bind(skeleton);
    meshes.push(mesh);
  }
  const B = Object.fromEntries(bones.map((b) => [b.name, b]));

  // ---- rest data for the arm IK (L frame)
  const fireL = group.worldToLocal(new THREE.Vector3(FIRE.x, (FIRE.y || y0) + 0.25, FIRE.z));
  const arm = {};
  for (const sd of ['L', 'R']) {
    const S = JOINTS[sd], nm = sd === 'L' ? 'left' : 'right', H = HAND_FRAMES[sd];
    const s0 = V(S.upperArm), e0 = V(S.lowerArm), w0 = V(S.hand);
    const ua0 = e0.clone().sub(s0), fa0 = w0.clone().sub(e0);
    const n0 = new THREE.Vector3().crossVectors(ua0, fa0).normalize();
    const f0 = V(H.f), pn0 = V(H.n), t0 = V(H.t);
    arm[sd] = { nm, s: S.s, s0, e0, w0, a: ua0.length(), b: fa0.length(), ua0, fa0, n0, f0, pn0, handed: Math.sign(t0.dot(new THREE.Vector3().crossVectors(f0, pn0))) };
  }
  const curlAxis = {};
  for (const sd of ['L', 'R']) { const H = HAND_FRAMES[sd]; curlAxis[sd] = new THREE.Vector3().crossVectors(V(H.f), V(H.n)).normalize(); }

  const qTmp = new THREE.Quaternion(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const eul = (b, x, y, z) => { b.quaternion.setFromEuler(new THREE.Euler(x, y, z, 'YXZ')); };
  const groupQ = new THREE.Quaternion();
  const lQuat = (bone, out) => { bone.getWorldQuaternion(out); return out.premultiply(groupQ.clone().invert()); };
  const lPos = (bone) => group.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));

  // ---- glances: held looks chosen per 7 s cell, eased 1.4 s turns (pure function of t)
  const LOOKS_DAY = [[-0.32, -0.05], [0, -0.02], [0.36, 0.02], [0.24, 0.18], [-0.2, -0.12], [0.1, 0.05]];
  const LOOKS_FIRE = [[0.30, 0.26], [0.34, 0.22], [0.15, 0.1], [0.38, 0.3]];
  function lookAt(t, fireK) {
    const C = 7, k = Math.floor(t / C), u = t / C - k;
    const pick = (kk) => {
      const d = LOOKS_DAY[Math.floor(h1(kk * 1.37) * LOOKS_DAY.length)], f = LOOKS_FIRE[Math.floor(h1(kk * 2.11 + 5) * LOOKS_FIRE.length)];
      return [d[0] + (f[0] - d[0]) * fireK, d[1] + (f[1] - d[1]) * fireK];
    };
    const a = pick(k - 1), b = pick(k), e = ss(0, 0.2, u);
    return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
  }

  function solveArm(sd, target, pole, handQ, wHand, curl) {
    const A = arm[sd];
    const S = lPos(B[A.nm + 'UpperArm']);
    const d = Math.min(Math.max(target.distanceTo(S), 0.08), A.a + A.b - 1e-3);
    const u = target.clone().sub(S).normalize();
    const pp = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u))).normalize();
    const ca = (A.a * A.a + d * d - A.b * A.b) / (2 * A.a * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    const E = S.clone().add(u.clone().multiplyScalar(A.a * ca)).add(pp.clone().multiplyScalar(A.a * sa));
    const W = S.clone().add(u.clone().multiplyScalar(d));
    const ua1 = E.clone().sub(S), fa1 = W.clone().sub(E), n1 = new THREE.Vector3().crossVectors(ua1, fa1).normalize();
    const Rua = mapFrames(A.ua0, A.n0, ua1, n1), Rfa = mapFrames(A.fa0, A.n0, fa1, n1);
    const parentQ = lQuat(B[A.nm + 'Shoulder'], qA);
    B[A.nm + 'UpperArm'].quaternion.copy(parentQ.clone().invert().multiply(Rua));
    B[A.nm + 'LowerArm'].quaternion.copy(Rua.clone().invert().multiply(Rfa));
    // hand: follow the forearm (hug) or turn the palm to the fire
    const Rh = Rfa.clone().slerp(handQ || Rfa, wHand);
    B[A.nm + 'Hand'].quaternion.copy(Rfa.clone().invert().multiply(Rh));
    B[A.nm + 'Fingers'].quaternion.setFromAxisAngle(curlAxis[sd], curl);
    B[A.nm + 'FingerTips'].quaternion.setFromAxisAngle(curlAxis[sd], curl * 1.2);
    B[A.nm + 'Thumb'].quaternion.setFromAxisAngle(curlAxis[sd], curl * 0.4);
  }

  let last = null; const dbgT = [];
  function pose(t, P) {
    group.getWorldQuaternion(groupQ);
    const fireK = ss(0.25, 0.6, P.flame || 0);
    const hunch = Math.max(ss(0.15, 0.7, P.rain || 0), 0.5 * ss(0.55, 0.95, P.wind || 0));
    const br = Math.sin(t * 2 * Math.PI / 4.6), br2 = Math.sin(t * 2 * Math.PI / 4.6 - 0.6);
    const shiver = hunch * (P.night ? 1 : 0.5) * 0.006 * Math.sin(t * 41) * Math.sin(t * 2.3) ** 2;
    // warming the hands: 26 s cycles, active in most of them while the fire burns
    const C = 26, k = Math.floor(t / C), tin = t - k * C;
    const on = h1(k * 3.7 + 1) < 0.75 ? 1 : 0;
    const warm = fireK * (1 - hunch) * on * ss(3, 4.8, tin) * (1 - ss(15.5, 17.3, tin));
    const sway = 0.018 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1);
    // spine: hunched in rain, breathing, a slow sway; leaning in a little toward the fire while warming
    const [yaw0] = lookAt(t, fireK), yawB = yaw0 * (1 - 0.7 * hunch);
    eul(B.spine, 0.05 * hunch + 0.004 * br + 0.04 * warm, sway * 0.5 + yawB * 0.12, sway * 0.4);
    eul(B.chest, 0.07 * hunch + 0.010 * br + shiver + 0.03 * warm, sway * 0.4 + yawB * 0.18, 0);
    eul(B.upperChest, 0.05 * hunch - 0.012 * br2, 0, 0);
    for (const [nm, s] of [['left', 1], ['right', -1]]) eul(B[nm + 'Shoulder'], 0, 0, s * (-0.025 * br2 - 0.05 * hunch));
    const [yaw, pitch] = lookAt(t, fireK);
    const yawH = yaw * (1 - 0.7 * hunch), pitchH = pitch * (1 - hunch) + 0.38 * hunch;
    eul(B.neck, pitchH * 0.45, yawH * 0.30, 0);
    eul(B.head, pitchH * 0.55, yawH * 0.40, -yawH * 0.06);
    group.updateMatrixWorld(true);
    // arms: hug the shins (rest) ⟷ warm the hands (IK targets in front of the knees, palms to the fire)
    const rub = 0.012 * Math.sin(tin * 2 * Math.PI * 0.7) * ss(6, 8, tin);
    for (const sd of ['L', 'R']) {
      const A = arm[sd], nm = A.nm;
      // where the rest hand is now (follows the spine)
      B[nm + 'UpperArm'].quaternion.identity(); B[nm + 'LowerArm'].quaternion.identity(); B[nm + 'Hand'].quaternion.identity();
      group.updateMatrixWorld(true);
      const hug = lPos(B[nm + 'Hand']);
      // tighter hug in the rain: wrists pulled 1.5 cm toward the body
      hug.z -= 0.015 * hunch;
      const warmP = new THREE.Vector3(0.07 + A.s * 0.105 + (sd === 'L' ? rub : -rub), 0.545, 0.50); // over the knees, toward the fire
      const e = warm;
      const T = hug.clone().lerp(warmP, e);
      T.y += 0.10 * Math.sin(Math.PI * e); T.z += 0.06 * Math.sin(Math.PI * e);  // lift over the knees on the way
      const pole = new THREE.Vector3(A.s * 0.85, -0.5, -0.15); dbgT[sd === 'L' ? 0 : 1] = T.clone();
      let handQ = null;
      if (e > 0.001) {
        // palm turned to the flames, fingers relaxed forward and up (not a raised "stop" hand)
        const n1 = fireL.clone().sub(warmP).normalize().lerp(new THREE.Vector3(0, -0.35, 1).normalize(), 0.35).normalize();
        const fw = Z.clone().multiplyScalar(0.75).addScaledVector(Y, 0.66).addScaledVector(X, -A.s * 0.12);
        const f1 = fw.addScaledVector(n1, -fw.dot(n1)).normalize();
        handQ = mapFrames(A.f0, A.pn0, f1, n1);
      }
      if (e < 0.001 && hunch < 0.001) {   // pure rest pose: no IK needed (exact bind)
        B[nm + 'Fingers'].quaternion.identity(); B[nm + 'FingerTips'].quaternion.identity(); B[nm + 'Thumb'].quaternion.identity();
        continue;
      }
      solveArm(sd, T, pole, handQ, ss(0.3, 0.9, e), 0.35 * hunch + 0.12 * e);
    }
    group.updateMatrixWorld(true);
    const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
    last = { warm: +warm.toFixed(3), hunch: +hunch.toFixed(3), yaw: +yawH.toFixed(3), pitch: +pitchH.toFixed(3), fireK: +fireK.toFixed(3),
      handL: r3(lPos(B.leftHand)), handR: r3(lPos(B.rightHand)), tgt: dbgT.map(r3), fire: r3(fireL) };
  }

  G.personStatus = 'code (sdf)';
  G.person = { group, meshes, skeleton, bones: B, pose: () => last };
  return {
    reflect: [group], status: G.personStatus,
    update(t, dt, P) { pose(t, P); },
  };
}
