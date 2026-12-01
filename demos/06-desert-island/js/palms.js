// Two coconut palms: curved arched tube trunk with leaf scar rings, swollen base; crown of 14–17 fronds, each a curved drooping rachis + two rows of
// narrow leaflets in a V (young fronds upright in the middle, old ones drooping low and yellowing, dry fronds hanging along the trunk, torn leaflets); coconut cluster.
// Layered wind in the vertex shader (procedural/vegetation.md section 5): trunk bends slowly at 0,2–0,6 Hz → fronds lean with the wind and
// bounce → leaflets flutter at 4–12 Hz. Storm: crown blown hard to one side, fronds flipped over, leaflets flapping.
// Shadows: MeshDepthMaterial patched with the same wind function, so the shadows move in sync with the trees.
import * as THREE from 'three';
import { mulberry32 } from './procgen-core.js';

const PALMS = [
  { x: -4.6, z: -46.6, H: 9.3, lean: [-1, 0.3], leanAmt: 0.34, nFr: 17, seed: 11, nuts: 5 },
  { x: -1.3, z: -48.7, H: 7.4, lean: [0.9, 0.2], leanAmt: 0.22, nFr: 14, seed: 23, nuts: 0 },
];

const WIND_GLSL = /* glsl */`
uniform float uWind, uGust, uWindT;  // uWindT = ∫W dτ: pha = a·t + b·∫W thay cho (a + b·W)·t
uniform vec2 uWindDir;
uniform vec3 uCrown; uniform float uH, uPseed;
attribute vec4 aW; attribute vec4 aD;
varying float vKind; varying float vH; varying vec3 vWp; varying float vLeafW;
vec3 rotA(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v*c + cross(k, v)*s + k*dot(k, v)*(1. - c); }
void palmWind(inout vec3 p, inout vec3 n){
  float W = uWind;
  float g = 0.75 + 0.5*uGust;
  vec3 wd = vec3(uWindDir.x, 0., uWindDir.y);
  float sway = sin(uTime*0.55 + uPseed)*0.6 + sin(uTime*0.21 + uPseed*2.)*0.4;
  float bendTop = uH*(0.02*W + 0.09*W*W*g + (0.006 + 0.03*W)*sway);
  float kind = aW.w;
  float s = kind < 0.5 ? aW.x : 1.0;
  vec3 tOff = wd*bendTop*s*s - vec3(0., bendTop*bendTop/uH*0.6*s*s*s, 0.);
  if (kind > 0.5 && kind < 1.5){
    vec3 r = p - uCrown;
    float u = aW.x;
    vec3 D = aD.xyz;
    float fs = aD.w*7.3 + D.x*5.1 + D.z*3.7;
    vec3 T = normalize(wd + vec3(0., 0.10 - 0.35*aD.w, 0.));
    float k = min((0.14*W + 0.55*W*W)*g*(0.8 + 0.2*aD.w), 0.78);
    vec3 ax = cross(D, T); float sa = length(ax);
    ax = sa < 1e-3 ? normalize(cross(D, vec3(0., 1., 0.)) + 1e-4) : ax/sa;
    float ang = acos(clamp(dot(D, T), -1., 1.))*k*mix(0.55, 1.0, u);
    vec3 ax2 = normalize(cross(D, vec3(0., 1., 0.)) + vec3(1e-4));
    float fl = sin(1.1*uTime + 1.7*uWindT + fs)*0.6 + sin(2.3*uTime + 2.2*uWindT + fs*1.7)*0.4;
    float bob = fl*(0.05 + 0.26*W)*u;
    p = uCrown + rotA(rotA(r, ax2, bob), ax, ang);
    n = rotA(rotA(n, ax2, bob), ax, ang);
    p += (n*0.65 + wd*0.35)*sin(4.5*uTime + 7.5*uWindT + aW.z*57. + u*9.)*(0.010 + 0.085*W)*aW.y;
  }
  p += tOff;
}
`;

function buildPalm(def, G) {
  const rnd = mulberry32(def.seed);
  const P = [], N = [], C = [], A = [], D = [], I = [];
  let vi = 0;
  const y0 = G.heightAt(def.x, def.z) - 0.15;
  const base = new THREE.Vector3(def.x, y0, def.z);
  const L = new THREE.Vector3(def.lean[0], 0, def.lean[1]).normalize();
  const H = def.H, la = def.leanAmt * H;
  const curve = (s) => base.clone().add(new THREE.Vector3(0, H * s, 0)).addScaledVector(L, la * (1.5 * s - 0.5 * s * s));
  const tang = (s) => new THREE.Vector3(0, H, 0).addScaledVector(L, la * (1.5 - s)).normalize();
  const vert = (p, n, c, a, d) => { P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); C.push(c[0], c[1], c[2]); A.push(...a); D.push(...d); return vi++; };

  // --- trunk
  const RS = 44, RR = 10;
  for (let i = 0; i <= RS; i++) {
    const s = i / RS, c = curve(s), t = tang(s);
    const side = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 0, 1)).normalize(), bi = new THREE.Vector3().crossVectors(side, t);
    const r = 0.18 * (1 - 0.32 * s) + 0.15 * Math.exp(-s * 26) + 0.02 * Math.exp(-(((s - 0.97) / 0.03) ** 2));
    const tone = 0.85 + 0.25 * s + (rnd() - 0.5) * 0.06;
    for (let j = 0; j <= RR; j++) {
      const a = (j / RR) * Math.PI * 2;
      const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(bi, Math.sin(a));
      const rr = r * (1 + 0.03 * Math.sin(a * 3 + s * 20));
      vert(c.clone().addScaledVector(n, rr), n, [0.30 * tone, 0.26 * tone, 0.21 * tone], [s, s * H, rnd(), 0], [0, 0, 0, 0]);
    }
  }
  for (let i = 0; i < RS; i++) for (let j = 0; j < RR; j++) { const a = i * (RR + 1) + j, b = a + RR + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  const crown = curve(1).add(new THREE.Vector3(0, 0.08, 0));

  // --- exposed root mass on the sand: a few small lumps spreading around the base
  for (let k = 0; k < 9; k++) {
    const a = rnd() * 6.28, len = 0.25 + rnd() * 0.2, p0 = base.clone().add(new THREE.Vector3(0, 0.12, 0));
    const dir = new THREE.Vector3(Math.cos(a), -0.35, Math.sin(a)).normalize(), side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const p1 = p0.clone().addScaledVector(dir, len), up = new THREE.Vector3(0, 1, 0);
    const w = 0.035, c = [0.16, 0.13, 0.10];
    const q = [p0.clone().addScaledVector(side, w), p0.clone().addScaledVector(side, -w), p1.clone().addScaledVector(side, w * 0.4), p1.clone().addScaledVector(side, -w * 0.4), p0.clone().addScaledVector(up, w * 1.5)];
    const ids = q.map((p) => vert(p, up, c, [0.02, 0, 0, 0], [0, 0, 0, 0]));
    I.push(ids[0], ids[2], ids[4], ids[2], ids[3], ids[4], ids[3], ids[1], ids[4]);
  }

  // --- coconut cluster (one palm only): 3–6 fruits bunched at the crown base, green and brown mixed, on the side seen from the camera;
  // attached to the top so it sways with the crown (kind 2 = follows the trunk bend)
  const toCam = new THREE.Vector3(9 - crown.x, 0, 0 - crown.z).normalize();
  const nutCol = [[0.11, 0.16, 0.035], [0.27, 0.15, 0.06], [0.13, 0.17, 0.04], [0.22, 0.12, 0.05]];
  // Keep the random sequence of the approved version: round 1 consumed 8 fruits × (5 + 63 vertices) = 544 rnd() calls here; the coconut cluster
  // now uses its own stream, so every frond after it is built exactly as in round 1 (round 2 accidentally shifted the crown shape — fixed in round 3).
  for (let k = 0; k < 544; k++) rnd();
  const nr = mulberry32(def.seed * 7919 + 17);
  const NN = def.nuts || 0;
  for (let k = 0; k < NN; k++) {
    const a = Math.atan2(toCam.z, toCam.x) + (k - (NN - 1) / 2) * 0.55 + (nr() - 0.5) * 0.2, rr = 0.16 + nr() * 0.08;
    const c0 = crown.clone().add(new THREE.Vector3(Math.cos(a) * rr, -0.30 - (k % 2) * 0.16 - nr() * 0.06, Math.sin(a) * rr));
    const g = new THREE.SphereGeometry(0.13 + nr() * 0.02, 10, 8);
    const col = nutCol[k % nutCol.length];
    const off = vi;
    for (let m = 0; m < g.attributes.position.count; m++) {
      const v = new THREE.Vector3().fromBufferAttribute(g.attributes.position, m); v.y *= 1.12;
      vert(v.clone().add(c0), v.clone().normalize(), col, [1, 0, nr(), 2], [0, 0, 0, 0]);
    }
    for (let m = 0; m < g.index.count; m++) I.push(off + g.index.array[m]);
  }
  for (let k = 0; k < 10; k++) { // brown fibrous leaf sheaths wrapping the top
    const a = (k / 10) * 6.28 + rnd() * 0.4, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const p0 = crown.clone().add(new THREE.Vector3(0, -0.45 + rnd() * 0.15, 0)), p1 = p0.clone().addScaledVector(d, 0.28).add(new THREE.Vector3(0, 0.45, 0));
    const side = new THREE.Vector3(-d.z, 0, d.x), c = [0.17, 0.12, 0.07];
    const ids = [p0.clone().addScaledVector(side, 0.09), p0.clone().addScaledVector(side, -0.09), p1.clone().addScaledVector(side, 0.05), p1.clone().addScaledVector(side, -0.05)].map((p) => vert(p, d, c, [1, 0, 0, 2], [0, 0, 0, 0]));
    I.push(ids[0], ids[1], ids[2], ids[1], ids[3], ids[2]);
  }

  // --- fronds
  const nF = def.nFr;
  for (let f = 0; f < nF; f++) {
    const age = f / (nF - 1);                           // 0 = young (middle, upright), 1 = old (drooping, yellow)
    const dead = f >= nF - 1;
    const az = f * 2.39996 + rnd() * 0.3;
    const el0 = dead ? -1.25 : (70 - 85 * age + (rnd() - 0.5) * 12) * Math.PI / 180;
    const droop = dead ? 0.5 : (0.35 + 0.95 * age) * (0.85 + rnd() * 0.3);
    const len = dead ? 3.0 : (3.0 + 1.7 * Math.sin(Math.PI * Math.min(1, 0.25 + age * 0.9))) * (H / 9.3) ** 0.5 * (0.9 + rnd() * 0.2);
    const hdir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const STEPS = 12, pts = [], tans = [];
    let p = crown.clone().addScaledVector(hdir, 0.12);
    for (let k = 0; k <= STEPS; k++) {
      const u = k / STEPS, el = el0 - droop * Math.pow(u, 1.4);
      const t = hdir.clone().multiplyScalar(Math.cos(el)).add(new THREE.Vector3(0, Math.sin(el), 0));
      pts.push(p.clone()); tans.push(t.clone());
      p = p.clone().addScaledVector(t, len / STEPS);
    }
    const tip = pts[STEPS], Dd = tip.clone().sub(crown).normalize();
    const dvec = [Dd.x, Dd.y, Dd.z, age];
    const green = dead ? [0.15, 0.09, 0.04] : age > 0.82 ? [0.20, 0.16, 0.04] : age < 0.18 ? [0.085, 0.15, 0.035] : [0.055, 0.112, 0.028];
    const at = (u) => { const x = u * STEPS, k = Math.min(STEPS - 1, Math.floor(x)), fr = x - k; return [pts[k].clone().lerp(pts[k + 1], fr), tans[k].clone().lerp(tans[k + 1], fr).normalize()]; };
    // rachis (triangular prism)
    for (let k = 0; k <= STEPS; k++) {
      const u = k / STEPS, [c, t] = [pts[k], tans[k]];
      const s1 = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)).normalize(), s2 = new THREE.Vector3().crossVectors(s1, t);
      const r = 0.045 * (1 - 0.75 * u) + 0.008;
      for (let j = 0; j < 3; j++) {
        const a = j * 2.094, n = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a));
        vert(c.clone().addScaledVector(n, r), n, dead ? green : [0.16, 0.15, 0.06], [u, 0, rnd(), 1], dvec);
      }
    }
    const b0 = vi - (STEPS + 1) * 3;
    for (let k = 0; k < STEPS; k++) for (let j = 0; j < 3; j++) { const a = b0 + k * 3 + j, b = b0 + k * 3 + ((j + 1) % 3); I.push(a, a + 3, b, b, a + 3, b + 3); }
    // leaflets: two rows, V-shaped, drooping along the length
    const NP = dead ? 20 : 40;
    for (let k = 0; k < NP; k++) {
      const u = 0.10 + 0.87 * (k / (NP - 1));
      const [c, t] = at(u);
      let S = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0));
      if (S.length() < 1e-3) S.set(1, 0, 0); S.normalize();
      const B = new THREE.Vector3().crossVectors(S, t).normalize();
      for (const side of [-1, 1]) {
        if (rnd() < (dead ? 0.25 : 0.06 + 0.1 * age)) continue;           // torn, missing leaflets
        let ll = (0.92 * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * u)), 0.6) + 0.12) * (len / 4.4) * (0.85 + rnd() * 0.3);
        if (rnd() < 0.1) ll *= 0.5;
        const vA = (dead ? 1.2 : 0.42 + 0.25 * age) + (rnd() - 0.5) * 0.15;
        const dirL = S.clone().multiplyScalar(side * Math.cos(vA)).addScaledVector(t, 0.55).addScaledVector(B, -Math.sin(vA)).normalize();
        const sag = (0.16 + 0.3 * age) * (dead ? 2 : 1);
        const wdir = new THREE.Vector3().crossVectors(dirL, B).normalize();
        const hw = 0.036 + 0.010 * rnd();
        const seed = rnd();
        const tint = 0.85 + rnd() * 0.3, ao = 0.55 + 0.45 * Math.min(1, u * 1.6);
        const SEG = 4;
        const first = vi;
        for (let m = 0; m <= SEG; m++) {
          const w = m / SEG;
          const q = c.clone().addScaledVector(dirL, ll * w).add(new THREE.Vector3(0, -ll * sag * w * w, 0));
          const wid = hw * (1 - 0.85 * w) * (m === 0 ? 0.5 : 1);
          const dry = w > 0.8 && !dead ? 0.3 * (w - 0.8) / 0.2 : 0;
          const col = [green[0] * tint * ao + dry * 0.12, green[1] * tint * ao + dry * 0.05, green[2] * tint * ao];
          const nrm = B.clone().addScaledVector(dirL, 0.35 * w).normalize();
          vert(q.clone().addScaledVector(wdir, wid), nrm, col, [u, w, seed, 1], dvec);
          vert(q.clone().addScaledVector(wdir, -wid), nrm, col, [u, w, seed, 1], dvec);
        }
        for (let m = 0; m < SEG; m++) { const a = first + m * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setAttribute('aW', new THREE.Float32BufferAttribute(A, 4));
  geo.setAttribute('aD', new THREE.Float32BufferAttribute(D, 4));
  geo.setIndex(I);
  geo.computeBoundingSphere(); geo.boundingSphere.radius += 6;
  return { geo, crown, H, base };
}

function palmMaterial(G, pu) {
  const U = G.uniforms;
  const uni = { uTime: U.uTime, uWindT: U.uWindT, uWind: U.uWind, uGust: U.uGust, uWindDir: U.uWindDir, uSunDir: U.uSunDir, uSunIrr: U.uSunIrr, uClay: U.uClay, uWet: U.uWet, ...pu };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'uniform float uTime;\n' + WIND_GLSL + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal); vec3 wP = position; palmWind(wP, objectNormal);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = wP; vKind = aW.w; vH = aW.y; vLeafW = aW.y; vWp = (modelMatrix*vec4(wP,1.)).xyz;');
    sh.fragmentShader = 'uniform vec3 uSunDir, uSunIrr; uniform float uClay, uWet; varying float vKind; varying float vH; varying vec3 vWp; varying float vLeafW;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  if (vKind < 0.5){ float ring = smoothstep(0.55, 0.9, abs(fract(vH/0.115) - 0.5)*2.); diffuseColor.rgb *= 1. - 0.32*ring; }
  diffuseColor.rgb *= mix(1., 0.7, uWet*(vKind < 0.5 ? 1. : 0.3));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vKind < 0.5 ? 0.92 : mix(0.62, 0.3, uWet);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (vKind > 0.5 && vKind < 1.5){ // leaves translucent when backlit
    vec3 Vw = normalize(cameraPosition - vWp);
    float bt = pow(max(dot(-Vw, uSunDir), 0.), 4.);
    totalEmissiveRadiance += uSunIrr*vec3(0.30, 0.42, 0.08)*0.05*bt*(1. - uClay);
  }`);
  };
  mat.customProgramCacheKey = () => 'palm';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'uniform float uTime;\n' + WIND_GLSL + sh.vertexShader
      .replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 nn_ = vec3(0., 1., 0.); palmWind(transformed, nn_);');
  };
  depth.customProgramCacheKey = () => 'palmDepth';
  return { mat, depth };
}

export function build(G) {
  const group = new THREE.Group(); group.name = 'palms';
  const crowns = [];
  for (const def of PALMS) {
    const { geo, crown, H, base } = buildPalm(def, G);
    crowns.push(crown);
    const pu = { uCrown: { value: crown }, uH: { value: H }, uPseed: { value: def.seed * 1.7 } };
    const { mat, depth } = palmMaterial(G, pu);
    const m = new THREE.Mesh(geo, mat);
    m.customDepthMaterial = depth; m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    G.aoSpots.push({ x: base.x, z: base.z, r: 0.9, k: 0.35 }, { x: crown.x, z: crown.z, r: 3.2, k: 0.18 });
    (G.colliders || (G.colliders = [])).push({ name: 'palm base', x: base.x, z: base.z, r: 0.45 });
  }
  // (round 3: removed leaves blowing off the palm crown — real palms here do not shed fronds/leaves in storm wind; storm-blown objects are in js/windblown.js)
  G.scene.add(group);
  G.palms = PALMS; G.crowns = crowns;
  return { reflect: [group], update() {} };
}
