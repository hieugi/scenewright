// Creatures: gulls circling (little flapping, grey back and wings, black wingtips, white belly; fly away at night, in rain, storm),
// sand-coloured ghost crabs scuttling sideways after the receding swash (hide in rain, storm), a shark fin cutting a V wake (sunny noon,
// appears on a ~34 s rhythm). Positions are functions of t; crabs use the same swash function as the sand shader (JS version).
import * as THREE from 'three';
import { mulberry32 } from './procgen-core.js';
import { shoreRadius } from './island.js';
import { buildSharkPath, sharkAt } from './shark-path.js';
import { ISLAND } from './config.js';

// ---- JS version of the swash function (glsl.js SHORE) so crabs follow the waterline exactly
const fract = (x) => x - Math.floor(x);
function hash11(p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
const waveH = (k) => 0.62 + 0.76 * hash11(k * 7.13 + 3.1);
function swashFront(a, t, surf, T, surfPh) {
  const ph = surfPh + a * 7 + 0.22 * Math.sin(a * 6.2832 * 5) + 0.10 * Math.sin(a * 6.2832 * 13 + 1.3) + 0.12; // = shorePhase(0, a) + 0.12 trong glsl.js
  const k = Math.floor(ph), tau = fract(ph) * T, tm = 0.4 * T, x = tau / tm;
  const R = surf * (1.5 + 1.9 * waveH(k + 11)) * (0.8 + 0.4 * Math.sin(a * 6.2832 * 4 + k * 1.7));
  return x < 2 ? R * (2 * x - x * x) : -1;
}

const GULL_VS = /* glsl */`
uniform float uTime, uGulls;
attribute vec4 aG; attribute vec4 aG2; attribute vec2 aPart;  // aPart: x part (0 body, 1 inner wing, 2 outer wing), y side (±1)
varying float vPartK; varying float vTip;
vec3 rx(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(v.x, c*v.y - s*v.z, s*v.y + c*v.z); }
void gull(inout vec3 p, inout vec3 n){
  float ph = aG2.y, sgn = aG2.x, thr = aG2.z;
  float R = aG.z, v = 7.5;
  float th = ph + uTime*v/R*sgn;
  float burst = smoothstep(0.82, 0.86, fract(uTime*0.07 + ph*0.31))*(1. - smoothstep(0.95, 0.99, fract(uTime*0.07 + ph*0.31)));
  float flap = sin(uTime*2.6*6.2832 + ph*5.)*0.62*burst;
  float side = aPart.y;
  if (aPart.x > 0.5){
    vec3 j = vec3(0., 0., 0.31*side);
    if (aPart.x > 1.5){ p = j + rx(p - j, side*(-0.28 - 0.5*flap)); n = rx(n, side*(-0.28 - 0.5*flap)); }
    vec3 r0 = vec3(0., 0., 0.04*side);
    p = r0 + rx(p - r0, side*(0.16 + flap)); n = rx(n, side*(0.16 + flap));
  }
  vec3 c = vec3(aG.x + R*cos(th), aG.w + 0.8*sin(uTime*0.33 + ph), aG.y + R*sin(th));
  vec3 F = normalize(vec3(-sin(th), 0., cos(th))*sgn);
  float bank = -0.32*sgn;
  vec3 Rt = normalize(cross(F, vec3(0., 1., 0.)));
  vec3 Up = cross(Rt, F);
  vec3 Rb = Rt*cos(bank) + Up*sin(bank), Ub = -Rt*sin(bank) + Up*cos(bank);
  float leave = clamp((thr*0.7 + 0.3 - uGulls)/0.3, 0., 1.);
  c += vec3(-F.z, 0.35, F.x)*leave*leave*260.;
  float sc = aG2.w*(1. - smoothstep(0.85, 1.0, leave));
  p = c + (F*p.x + Ub*p.y + Rb*p.z)*sc;
  n = F*n.x + Ub*n.y + Rb*n.z;
  vPartK = aPart.x; vTip = 0.;
}
`;

function gullGeometry() {
  // one bird in local space: x forward, y up, z right
  const P = [], C = [], K = [], I = [], TIP = [];
  const add = (p, col, part, side, tip = 0) => { P.push(...p); C.push(...col); K.push(part, side); TIP.push(tip); return P.length / 3 - 1; };
  const W = [0.82, 0.83, 0.84], G = [0.36, 0.38, 0.40], B = [0.03, 0.03, 0.035];
  // body: long rhombus
  const nose = add([0.24, 0.0, 0], W, 0, 0), tail = add([-0.26, 0.01, 0], W, 0, 0);
  const top = add([0.02, 0.055, 0], G, 0, 0), bot = add([0.02, -0.05, 0], W, 0, 0), l = add([0.02, 0, -0.05], W, 0, 0), r = add([0.02, 0, 0.05], W, 0, 0);
  for (const [a, b] of [[top, r], [r, bot], [bot, l], [l, top]]) { I.push(nose, a, b, tail, b, a); }
  const tl = add([-0.3, 0.01, -0.05], W, 0, 0), tr = add([-0.3, 0.01, 0.05], W, 0, 0); I.push(tail, tl, tr);
  for (const s of [-1, 1]) {
    // inner wing
    const a0 = add([0.07, 0.01, 0.04 * s], G, 1, s), a1 = add([-0.07, 0.01, 0.04 * s], G, 1, s);
    const b0 = add([0.06, 0.01, 0.31 * s], G, 1, s), b1 = add([-0.06, 0.01, 0.31 * s], G, 1, s);
    I.push(a0, b0, a1, a1, b0, b1);
    // outer wing, swept back, black wingtip
    const c0 = add([0.06, 0.01, 0.31 * s], G, 2, s), c1 = add([-0.06, 0.01, 0.31 * s], G, 2, s);
    const m0 = add([0.03, 0.01, 0.47 * s], G, 2, s), m1 = add([-0.07, 0.01, 0.47 * s], G, 2, s);
    const d0 = add([0.03, 0.01, 0.48 * s], B, 2, s, 1), d1 = add([-0.07, 0.01, 0.48 * s], B, 2, s, 1);
    const e = add([-0.10, 0.01, 0.64 * s], B, 2, s, 1);
    I.push(c0, m0, c1, c1, m0, m1, d0, e, d1);
  }
  return { P, C, K, I, TIP };
}

function crabGeometry() {
  const g = new THREE.SphereGeometry(1, 8, 5);
  g.scale(0.028, 0.012, 0.022); g.translate(0, 0.016, 0);
  const parts = [g];
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    const leg = new THREE.BoxGeometry(0.004, 0.004, 0.03);
    leg.rotateX(s * 0.6); leg.translate(-0.02 + k * 0.013, 0.01, s * 0.028); parts.push(leg);
  }
  const eye = new THREE.BoxGeometry(0.004, 0.012, 0.004); eye.translate(0.02, 0.026, 0.008); parts.push(eye);
  const eye2 = eye.clone(); eye2.translate(0, 0, -0.016); parts.push(eye2);
  const out = new THREE.BufferGeometry(); const pos = [], nrm = [];
  for (const p of parts) { const q = p.index ? p.toNonIndexed() : p; pos.push(...q.attributes.position.array); nrm.push(...q.attributes.normal.array); }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}

function finGeometry() {
  // dorsal fin: straight raked leading edge, concave trailing edge, base below the water
  const prof = [[0.30, -0.12], [0.24, 0.0], [0.10, 0.22], [-0.06, 0.44], [-0.10, 0.40], [-0.11, 0.30], [-0.14, 0.18], [-0.20, 0.06], [-0.28, -0.12]];
  const P = [], I = [], th = 0.022;
  for (const [x, y] of prof) { P.push(x, y, th, x, y, -th); }
  const n = prof.length;
  for (let i = 1; i < n - 1; i++) { I.push(0, i * 2, (i + 1) * 2); I.push(1, (i + 1) * 2 + 1, i * 2 + 1); }
  for (let i = 0; i < n - 1; i++) { const a = i * 2, b = (i + 1) * 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  return g;
}

export function build(G) {
  const U = G.uniforms;
  const rnd = mulberry32(8080);
  const root = new THREE.Group(); root.name = 'creatures';

  // ---- gulls
  const NG = 6, one = gullGeometry();
  const P = [], C = [], K = [], AG = [], AG2 = [], I = [], NRM = [];
  const GULLS = [[-3, -40, 16, 13], [6, -52, 22, 18], [10, -30, 11, 8.5], [-12, -55, 25, 21], [2, -36, 9, 10.5], [14, -46, 18, 15]];
  for (let gI = 0; gI < NG; gI++) {
    const off = P.length / 3, [cx, cz, R, h] = GULLS[gI];
    const gph = rnd() * 6.28, gsc = 1.05 + rnd() * 0.2;
    for (let v = 0; v < one.P.length / 3; v++) {
      P.push(one.P[v * 3], one.P[v * 3 + 1], one.P[v * 3 + 2]); C.push(...one.C.slice(v * 3, v * 3 + 3)); K.push(one.K[v * 2], one.K[v * 2 + 1]);
      NRM.push(0, 1, 0);
      AG.push(cx, cz, R, h); AG2.push(gI % 2 ? 1 : -1, gph, (gI + 0.5) / NG, gsc);
    }
    for (const i of one.I) I.push(off + i);
  }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); gg.setAttribute('normal', new THREE.Float32BufferAttribute(NRM, 3));
  gg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); gg.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 2));
  gg.setAttribute('aG', new THREE.Float32BufferAttribute(AG, 4)); gg.setAttribute('aG2', new THREE.Float32BufferAttribute(AG2, 4)); gg.setIndex(I);
  const gu = { uTime: U.uTime, uGulls: { value: 1 }, uClay: U.uClay };
  const gm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  gm.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, gu);
    sh.vertexShader = GULL_VS + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0., 1., 0.); vec3 gP = position; gull(gP, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = gP;');
    sh.fragmentShader = 'uniform float uClay; varying float vPartK;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  if (!gl_FrontFacing && vPartK > 0.5 && diffuseColor.r > 0.1) diffuseColor.rgb = vec3(0.78, 0.79, 0.80); // white wing underside
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);`);
  };
  gm.customProgramCacheKey = () => 'gull';
  const gulls = new THREE.Mesh(gg, gm); gulls.frustumCulled = false; root.add(gulls);

  // ---- cua ma
  const NC = 7;
  const crabs = new THREE.InstancedMesh(crabGeometry(), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.47, 0.36), roughness: 0.7 }), NC);
  crabs.castShadow = true; crabs.frustumCulled = false; root.add(crabs);
  const crabDefs = [];
  for (let i = 0; i < NC; i++) {
    const th = 1.05 + (i / (NC - 1)) * 1.35 + (rnd() - 0.5) * 0.08;
    crabDefs.push({ th, e0: 1.0 + rnd() * 2.2, follow: rnd() < 0.6, seed: rnd() * 100, thr: (i + 0.5) / NC, cyc: 3 + rnd() * 3 });
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();

  // ---- shark fin
  const fin = new THREE.Mesh(finGeometry(), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.10, 0.11, 0.12), roughness: 0.45 }));
  fin.castShadow = false; root.add(fin);
  const sharkPath = buildSharkPath(4242);          // one patrolling shark, path is a deterministic function of t (shark-path.js)
  G.sharkAt = (t) => sharkAt(sharkPath, t);
  const TRAIL = [0.4, 0.8, 1.3, 1.9, 2.8, 4.4];   // short trail (≤ 3,5 s): only to bend the V slightly when turning, not to draw a swim path

  G.scene.add(root);
  return {
    update(t, dt, P) {
      gu.uGulls.value = P.gulls;
      gulls.visible = P.gulls > 0.01 || true;
      // crabs: scuttle sideways in bursts, stay on the swash edge, go into burrows in rain/storm or when inactive
      const surf = U.uSurf.value, T = U.uSurfT.value;
      for (let i = 0; i < NC; i++) {
        const d = crabDefs[i];
        const n = Math.floor(t / d.cyc + d.seed), f = fract(t / d.cyc + d.seed);
        const o0 = 0.9 * Math.sin(n * 1.7 + d.seed), o1 = 0.9 * Math.sin((n + 1) * 1.7 + d.seed);
        const dash = f < 0.8 ? 0 : Math.min(1, (f - 0.8) * d.cyc / 0.45);
        const along = o0 + (o1 - o0) * dash * dash * (3 - 2 * dash);
        const th = d.th + along / 13;
        const Rr = shoreRadius(th);
        const a = G.shore.sample(ISLAND.cx + Math.cos(th) * Rr, ISLAND.cz + Math.sin(th) * Rr).a;
        const front = swashFront(a, t, surf, T, P.surfPh);
        let e = d.follow ? Math.max(0.35, front + 0.55) : Math.max(d.e0, front + 0.6);
        const r = Rr - e;
        pos.set(ISLAND.cx + Math.cos(th) * r, 0, ISLAND.cz + Math.sin(th) * r);
        pos.y = G.heightAt(pos.x, pos.z) - 0.004;
        const show = Math.min(1, Math.max(0, (P.crabs - d.thr) / 0.12 + 0.5));
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -th + Math.PI / 2 + Math.PI / 2); // sideways crawl: body perpendicular to the running direction
        sc.setScalar(1.25 * show);
        m4.compose(pos, q, sc); crabs.setMatrixAt(i, m4);
      }
      crabs.instanceMatrix.needsUpdate = true;
      crabs.visible = P.crabs > 0.02;
      // shark: patrols back and forth, sometimes circles / drifts / dives, rarely crosses the frame (both directions)
      const s = G.sharkAt(t), head = s.h;
      // this visit shows only while its rank is under the rate of the current time and weather (fades over a 0.1 band)
      const pres = s.surf * Math.min(1, Math.max(0, (P.shark - s.rank) / 0.1 + 0.5)) * (P.shark > 0.02 ? 1 : 0);
      fin.position.set(s.x, -0.42 + 0.42 * Math.min(1, pres * 1.2) + 0.03 * Math.sin(t * 1.3), s.z);
      fin.rotation.set(0, -head, 0.0);
      fin.visible = pres > 0.01 && !G.off('shark');
      const fx = s.x + Math.cos(head) * 0.25, fz = s.z + Math.sin(head) * 0.25;
      U.uFin.value.set(fx, fz, head, pres);
      U.uFinP.value[0].set(fx, fz);
      for (let i = 0; i < TRAIL.length; i++) { const q = G.sharkAt(t - TRAIL[i]); U.uFinP.value[i + 1].set(q.x + Math.cos(q.h) * 0.25, q.z + Math.sin(q.h) * 0.25); }
      U.uFinV.value = s.v;
    },
  };
}
