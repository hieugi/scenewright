// Low vegetation and objects on the sand: dense glossy shrubs (filled dark core + loose leaves), sea grass in tufts,
// beach morning glory vines creeping on the sand, dry palm fronds and coconuts under the trunk, grey coral rocks at the waterline.
// Layered wind in the vertex shader (whole bush sways slowly with gusts, leaves flutter fast), amplitude by wind level.
import * as THREE from 'three';
import { smoothRock } from './rock.js';
import { mulberry32 } from './procgen-core.js';
import { PERSON, FIRE } from './config.js';

const WIND = /* glsl */`
uniform float uTime, uWind, uGust, uWindT; uniform vec2 uWindDir;
attribute vec4 aV;      // x: relative height (0 base → 1 tip), y: seed, z: softness, w: type (0 leaf, 1 grass, 2 static object)
varying float vKindV;
void vegWind(inout vec3 p){
  vKindV = aV.w;
  if (aV.w > 1.5) return;
  float W = uWind, g = 0.7 + 0.6*uGust;
  vec3 wd = vec3(uWindDir.x, 0., uWindDir.y);
  float ph = dot(p.xz, vec2(0.21, 0.17));
  float lean = (0.02 + 0.22*W*W*g)*aV.x*aV.z;
  float sway = (0.012 + 0.06*W)*aV.x*aV.z*sin(0.9*uTime + 0.8*uWindT + ph);
  float flut = (0.004 + 0.03*W)*aV.z*sin(6.*uTime + 9.*uWindT + aV.y*40.);
  p += wd*(lean + sway) + vec3(flut, flut*0.6, -flut*0.8);
  p.y -= lean*lean*0.5;
}
`;

function rockGeo(rnd, r, flat = 0.6) {
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];   // same 3 rnd() calls as before: everything placed later stays put
  return smoothRock(r, flat, ph, 3);
}

export function build(G) {
  const rnd = mulberry32(4242);
  const P = [], N = [], C = [], AV = [], I = [];
  let vi = 0;
  const vert = (p, n, c, a) => { P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); C.push(c[0], c[1], c[2]); AV.push(...a); return vi++; };
  const addGeo = (g, m, col, a, colFn) => {
    const p = g.attributes.position, n = g.attributes.normal, off = vi;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m);
      const nn = new THREE.Vector3().fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      vert(v, nn, colFn ? colFn(v, i) : col, typeof a === 'function' ? a(v) : a);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) I.push(off + g.index.array[i]);
    else for (let i = 0; i < p.count; i++) I.push(off + i);
  };
  const Y = (x, z) => G.heightAt(x, z);
  const clearOf = (x, z, r) => Math.hypot(x - PERSON.x, z - PERSON.z) > r + 1.2 && Math.hypot(x - FIRE.x, z - FIRE.z) > r + 1.6;

  // --- beach shrubs (Scaevola): dark core + thick glossy oval leaves
  const BUSH = [[-5.9, -45.2, 1.1], [-3.3, -47.9, 0.9], [-0.2, -47.2, 0.8], [1.8, -49.6, 1.2], [-7.4, -48.6, 1.0], [4.2, -46.9, 0.85], [-2.0, -51.0, 1.2], [6.6, -49.2, 0.9], [-9.0, -45.6, 0.75], [2.6, -44.2, 0.6]];
  for (const [bx, bz, s] of BUSH) {
    if (!clearOf(bx, bz, s)) continue;
    const by = Y(bx, bz) - 0.1, rx = 0.95 * s, ry = 0.62 * s, rz = 0.85 * s;
    const core = new THREE.SphereGeometry(1, 10, 7);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(bx, by + ry * 0.55, bz), new THREE.Quaternion(), new THREE.Vector3(rx * 0.85, ry * 0.8, rz * 0.85));
    addGeo(core, m, [0.018, 0.035, 0.012], (v) => [Math.max(0, (v.y - by) / (ry * 1.4)), rnd(), 0.4, 0]);
    const NL = Math.round(260 * s * s + 80);
    for (let k = 0; k < NL; k++) {
      // point on a half-ellipsoid, denser at the top and rim
      const u = rnd() * Math.PI * 2, v = Math.acos(1 - rnd() * 1.15);
      const nrm = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
      const depth = 0.75 + rnd() * 0.3;
      const c = new THREE.Vector3(bx + nrm.x * rx * depth, by + ry * 0.45 + nrm.y * ry * depth, bz + nrm.z * rz * depth);
      const out = nrm.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() * 0.6, rnd() - 0.5).multiplyScalar(0.9)).normalize();
      const t = new THREE.Vector3().crossVectors(out, new THREE.Vector3(rnd() - 0.5, 1, rnd() - 0.5)).normalize(), b = new THREE.Vector3().crossVectors(out, t);
      const L = 0.09 + rnd() * 0.05, Wd = L * 0.45;
      const h = Math.max(0, (c.y - by) / (ry * 1.4));
      const ao = 0.45 + 0.55 * Math.min(1, depth * nrm.y * 0.8 + 0.4);
      const tone = 0.85 + rnd() * 0.3, yel = rnd() < 0.08 ? 1 : 0;
      const col = yel ? [0.18 * tone, 0.16 * tone, 0.04] : [0.045 * tone * ao, 0.105 * tone * ao, 0.03 * tone * ao];
      const a = [h, rnd(), 1, 0];
      const q = [c.clone().addScaledVector(t, -L), c.clone().addScaledVector(b, Wd), c.clone().addScaledVector(t, L), c.clone().addScaledVector(b, -Wd)];
      const ids = q.map((p) => vert(p, out, col, a));
      I.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }
    G.aoSpots.push({ x: bx, z: bz, r: s * 1.25, k: 0.45 });
    (G.colliders || (G.colliders = [])).push({ name: 'bush', x: bx, z: bz, r: rx });
  }

  // --- sea grass in tufts
  for (let k = 0; k < 46; k++) {
    const a = rnd() * 6.28, r = 3 + rnd() * 8.5;
    const x = 0 + Math.cos(a) * r * 1.05 - 1.5, z = -46 + Math.sin(a) * r * 0.9;
    const sd = G.shore.sample(x, z).d;
    if (sd > -2.6 || !clearOf(x, z, 0.4)) continue;
    const y = Y(x, z), nb = 9 + (rnd() * 8 | 0), hgt = 0.25 + rnd() * 0.25;
    for (let b = 0; b < nb; b++) {
      const ba = rnd() * 6.28, lean = 0.2 + rnd() * 0.5;
      const dir = new THREE.Vector3(Math.cos(ba) * lean, 1, Math.sin(ba) * lean).normalize();
      const side = new THREE.Vector3(-Math.sin(ba), 0, Math.cos(ba)).multiplyScalar(0.012);
      const p0 = new THREE.Vector3(x + (rnd() - 0.5) * 0.12, y - 0.02, z + (rnd() - 0.5) * 0.12);
      const hb = hgt * (0.6 + rnd() * 0.6);
      const p1 = p0.clone().addScaledVector(dir, hb * 0.55), p2 = p0.clone().addScaledVector(dir, hb).add(new THREE.Vector3(Math.cos(ba) * hb * 0.25, -hb * 0.12, Math.sin(ba) * hb * 0.25));
      const tone = 0.8 + rnd() * 0.4, dry = rnd() < 0.3;
      const cl = dry ? [0.20 * tone, 0.17 * tone, 0.08] : [0.07 * tone, 0.11 * tone, 0.035];
      const n = new THREE.Vector3(0, 1, 0);
      const ids = [vert(p0.clone().add(side), n, cl, [0, rnd(), 1, 1]), vert(p0.clone().sub(side), n, cl, [0, rnd(), 1, 1]),
        vert(p1.clone().addScaledVector(side, 0.6), n, cl, [0.55, rnd(), 1, 1]), vert(p1.clone().addScaledVector(side, -0.6), n, cl, [0.55, rnd(), 1, 1]),
        vert(p2, n, cl, [1, rnd(), 1, 1])];
      I.push(ids[0], ids[1], ids[2], ids[1], ids[3], ids[2], ids[2], ids[3], ids[4]);
    }
  }

  // --- beach morning glory vines creeping on the sand (small round leaves along the stem)
  for (let k = 0; k < 7; k++) {
    let x = -8 + rnd() * 13, z = -50 + rnd() * 8;
    if (G.shore.sample(x, z).d > -3) continue;
    let a = rnd() * 6.28;
    for (let s = 0; s < 34; s++) {
      a += (rnd() - 0.5) * 0.6; x += Math.cos(a) * 0.14; z += Math.sin(a) * 0.14;
      if (!clearOf(x, z, 0.2)) break;
      const y = Y(x, z) + 0.02;
      const c = new THREE.Vector3(x + (rnd() - 0.5) * 0.1, y + 0.02, z + (rnd() - 0.5) * 0.1), r = 0.045 + rnd() * 0.02;
      const n = new THREE.Vector3((rnd() - 0.5) * 0.4, 1, (rnd() - 0.5) * 0.4).normalize();
      const t = new THREE.Vector3(1, 0, 0), b = new THREE.Vector3(0, 0, 1);
      const cl = [0.05 * (0.8 + rnd() * 0.4), 0.11, 0.035];
      const ctr = vert(c, n, cl, [0.3, rnd(), 0.35, 0]);
      const ring = [];
      for (let m = 0; m < 6; m++) { const aa = m / 6 * 6.28; ring.push(vert(c.clone().addScaledVector(t, Math.cos(aa) * r).addScaledVector(b, Math.sin(aa) * r), n, cl, [0.3, rnd(), 0.35, 0])); }
      for (let m = 0; m < 6; m++) I.push(ctr, ring[m], ring[(m + 1) % 6]);
    }
  }

  // --- fallen coconuts (2, under the fruiting palm, camera side), dry fronds lying on the sand under the trunk
  for (const pd of (G.palms || [])) {
    const nf = pd.nuts ? 2 : 0;
    for (let k = 0; k < nf; k++) {
      const a = 1.2 + k * 0.9 + rnd() * 0.3, r = 1.1 + rnd() * 0.8, x = pd.x + Math.cos(a) * r, z = pd.z + Math.sin(a) * r;
      if (!clearOf(x, z, 0.2) || (G.colliders || []).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.18)) continue;
      const g = new THREE.SphereGeometry(0.13, 10, 8);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, Y(x, z) + 0.07, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, 0.4)), new THREE.Vector3(1, 0.85, 1.2));
      addGeo(g, m, k ? [0.26, 0.15, 0.06] : [0.12, 0.15, 0.04], [0, 0, 0, 2]);
      (G.colliders || (G.colliders = [])).push({ name: 'fallen coconut', x, z, r: 0.16 });
    }
    for (let k = 0; k < 2; k++) {
      const a = rnd() * 6.28, x0 = pd.x + Math.cos(a) * 0.8, z0 = pd.z + Math.sin(a) * 0.8, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), s = new THREE.Vector3(-d.z, 0, d.x);
      for (let u = 0; u < 22; u++) {
        const c = new THREE.Vector3(x0 + d.x * u * 0.15, 0, z0 + d.z * u * 0.15); c.y = Y(c.x, c.z) + 0.03;
        for (const sg of [-1, 1]) {
          const ll = 0.45 * Math.sin(Math.PI * (0.1 + u / 25));
          const tipP = c.clone().addScaledVector(s, sg * ll).addScaledVector(d, ll * 0.5); tipP.y = Y(tipP.x, tipP.z) + 0.02;
          const cl = [0.17, 0.12, 0.06], n = new THREE.Vector3(0, 1, 0);
          const ids = [vert(c.clone().addScaledVector(d, -0.03), n, cl, [0, 0, 0, 2]), vert(c.clone().addScaledVector(d, 0.03), n, cl, [0, 0, 0, 2]), vert(tipP, n, cl, [0, 0, 0, 2])];
          I.push(ids[0], ids[1], ids[2]);
        }
      }
    }
  }

  // --- grey coral rocks at the waterline (a few boulders with their feet underwater)
  const rocks = [];
  for (let k = 0; k < 9; k++) {
    const a = 0.4 + rnd() * 5.6, R = 13 + rnd() * 1.5;
    let x = Math.cos(a) * R, z = -45 + Math.sin(a) * R;
    // place right at the waterline: search along the radius for a shore distance of ~ -0.3…+1
    for (let it = 0; it < 30; it++) { const d = G.shore.sample(x, z).d; if (Math.abs(d - 0.2) < 0.3) break; const s = d > 0.2 ? -0.4 : 0.4; x += Math.cos(a) * s; z += Math.sin(a) * s; }
    if (!clearOf(x, z, 0.6)) continue;
    const r = 0.25 + rnd() * 0.35;
    const g = rockGeo(rnd, r, 0.55 + rnd() * 0.2);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, Y(x, z) - r * 0.15, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6, 0)), new THREE.Vector3(1, 1, 1));
    const base = 0.26 + rnd() * 0.1;
    addGeo(g, m, null, [0, 0, 0, 2], (v, i) => { const s = (0.85 + 0.3 * Math.sin(v.x * 21) * Math.sin(v.z * 17)) * g.userData.shade[i]; const wet = v.y < 0.15 ? 0.6 : 1; return [base * s * wet, base * s * 0.97 * wet, base * s * 0.9 * wet]; });
    rocks.push([x, z]); (G.colliders || (G.colliders = [])).push({ name: 'rock', x, z, r });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setAttribute('aV', new THREE.Float32BufferAttribute(AV, 4));
  geo.setIndex(I);
  const U = G.uniforms;
  const uni = { uTime: U.uTime, uWindT: U.uWindT, uWind: U.uWind, uGust: U.uGust, uWindDir: U.uWindDir, uClay: U.uClay, uWet: U.uWet };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = WIND + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vegWind(transformed);');
    sh.fragmentShader = 'uniform float uClay, uWet; varying float vKindV;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(1., 0.75, uWet*step(1.5, vKindV)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vKindV > 1.5 ? mix(0.9, 0.4, uWet) : mix(0.5, 0.3, uWet);');
  };
  mat.customProgramCacheKey = () => 'veg';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, uni); sh.vertexShader = WIND + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vegWind(transformed);'); };
  depth.customProgramCacheKey = () => 'vegDepth';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'vegetation';
  G.scene.add(mesh);
  G.rocks = rocks;
  return { reflect: [mesh], update() {} };
}
