// Shipwreck debris and flotsam (built in code): broken planks, a hull section with ribs, a broken mast stuck in the sand with a torn
// sail draped over it (the castaway's makeshift shelter), a crate broken open on one side, a barrel lying on its side, a rope coil, a bottle.
// Placement per procedural/scene-assembly.md: each object has a collision shape (circle on XZ), is set onto the sand by calculation
// (partly sunk), overlap-checked against the person, log, fire, bushes, rocks, coconuts → `__check().overlaps`; odd-numbered clusters (3 · 3 · 3) and
// planks/hull pointing toward the person and the fire to lead the eye. Objects at the waterline bob with the exact shore wave phase, bobbing
// harder in storms; rain makes wood and cloth darker and glossier.
import * as THREE from 'three';
import { mulberry32 } from './procgen-core.js';
import { PERSON, FIRE, WIND_DIR } from './config.js';

const WOOD = [0.30, 0.25, 0.19], WOOD_D = [0.20, 0.15, 0.10], CANVAS = [0.34, 0.31, 0.25], ROPE = [0.36, 0.29, 0.18], GLASS = [0.05, 0.10, 0.06];

// batch coloured geometry + attribute aD (x: "cloth" amount for wind sway, y: pre-wet, z: grain type 0 wood / 1 cloth / 2 rope / 3 glass)
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.D = []; this.I = []; }
  add(g, m, col, d = [0, 0, 0]) {
    const p = g.attributes.position, n = g.attributes.normal, off = this.P.length / 3, nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); w.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.P.push(v.x, v.y, v.z); this.N.push(w.x, w.y, w.z);
      const c = typeof col === 'function' ? col(v, i) : col; this.C.push(c[0], c[1], c[2]);
      const dd = typeof d === 'function' ? d(v, i) : d; this.D.push(dd[0], dd[1], dd[2]);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.I.push(off + g.index.array[i]);
    else for (let i = 0; i < p.count; i++) this.I.push(off + i);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aD', new THREE.Float32BufferAttribute(this.D, 3));
    g.setIndex(this.I); g.computeBoundingSphere(); return g;
  }
}
const M = (pos, rot = [0, 0, 0], sc = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot, 'YXZ')), new THREE.Vector3(...sc));
const tone = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// broken plank: thin box, one jagged end (randomly shifted vertices)
function plank(rnd, len, w = 0.2, th = 0.03) {
  const g = new THREE.BoxGeometry(len, th, w, 6, 1, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    if (x > len / 2 - 0.01) p.setX(i, x - rnd() * 0.12 - (Math.abs(p.getZ(i)) < 0.01 ? 0.08 : 0));
    p.setY(i, p.getY(i) + Math.sin(x * 3) * 0.006);
  }
  g.computeVertexNormals(); return g;
}

export function build(G) {
  const rnd = mulberry32(9393), U = G.uniforms, Y = (x, z) => G.heightAt(x, z);
  const st = new Batch();
  const placed = [];
  const col = (G.colliders || (G.colliders = []));
  // place an object: centre (x, z), collision radius r; check overlap against every existing collider
  const put = (name, x, z, r, group) => { placed.push({ name, x, z, r, group }); col.push({ name, x, z, r, group }); };
  // find free space near (x, z) along a spiral, meeting a condition (e.g. distance to shore) — non-overlapping placement
  const freeSpot = (x, z, r, ok = () => true) => {
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4, d = i === 0 ? 0 : 0.25 + i * 0.06, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ok(px, pz) && !col.some((c) => Math.hypot(c.x - px, c.z - pz) < c.r + r)) return [px, pz];
    }
    return [x, z];
  };
  // direction from a point toward the person (leading the eye)
  const toward = (x, z, tx = PERSON.x, tz = PERSON.z) => Math.atan2(-(tz - z), tx - x);

  // ---- cluster A (next to the person, screen right): broken crate, barrel on its side, rope coil
  { // crate 0,5 × 0,4 × 0,42, missing one side and the lid, a fallen board leaning against it
    const x = 0.4, z = -34.5, y = Y(x, z) - 0.16, a = 0.5;   // sunk 16 cm, tilted
    const parts = [[[0, 0.2, -0.2], [0.5, 0.4, 0.025]], [[-0.24, 0.2, 0], [0.025, 0.4, 0.4]], [[0.24, 0.2, 0], [0.025, 0.4, 0.4]], [[0, 0.01, 0], [0.5, 0.025, 0.4]]];
    for (const [o, s] of parts) {
      const g = new THREE.BoxGeometry(s[0], s[1], s[2]);
      st.add(g, new THREE.Matrix4().multiplyMatrices(M([x, y, z], [0.12, a, -0.18]), M(o)), tone(WOOD, 0.85 + rnd() * 0.3));
    }
    for (let k = 0; k < 3; k++) { // broken crate slats
      const g = new THREE.BoxGeometry(0.03, 0.42, 0.03);
      st.add(g, new THREE.Matrix4().multiplyMatrices(M([x, y, z], [0.12, a, -0.18]), M([-0.24 + k * 0.24, 0.2, 0.2], [0, 0, 0.05 * k])), tone(WOOD_D, 1.1));
    }
    st.add(plank(rnd, 0.55, 0.12, 0.025), M([x + 0.32, Y(x + 0.32, z + 0.25) + 0.1, z + 0.25], [0.2, a + 0.3, 0.55]), tone(WOOD, 0.9));
    put('broken crate', x, z, 0.36);
  }
  { // barrel on its side, sunk 8 cm
    const x = 1.7, z = -35.6, r = 0.27, L = 0.75;
    const g = new THREE.CylinderGeometry(r, r, L, 16, 6, true), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const yy = p.getY(i), k = 1 + 0.12 * (1 - (2 * yy / L) ** 2); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
    const a = toward(x, z) + 0.2;
    st.add(g, M([x, Y(x, z) + r - 0.13, z], [0, a, Math.PI / 2]), (v) => { const s = Math.sin(Math.atan2(v.z - z, v.y) * 18) > 0.85 ? 0.7 : 1; return tone(WOOD, s * 0.95); });
    for (const e of [-1, 1]) { // lids at both ends (one lid broken: ring shape)
      const cap = e > 0 ? new THREE.CircleGeometry(r * 0.98, 16) : new THREE.RingGeometry(r * 0.55, r * 0.98, 16);
      st.add(cap, new THREE.Matrix4().multiplyMatrices(M([x, Y(x, z) + r - 0.13, z], [0, a, Math.PI / 2]), M([0, e * L / 2, 0], [e * -Math.PI / 2, 0, 0])), tone(WOOD_D, 1));
    }
    for (const ty of [-0.25, 0.25]) { // rusty iron hoops
      const t = new THREE.TorusGeometry(r * 1.1, 0.012, 4, 20);
      st.add(t, new THREE.Matrix4().multiplyMatrices(M([x, Y(x, z) + r - 0.13, z], [0, a, Math.PI / 2]), M([0, ty, 0], [Math.PI / 2, 0, 0])), [0.16, 0.08, 0.04]);
    }
    put('barrel', x, z, 0.42);
  }
  { // rope coil (flat spiral) + one stretched-out length
    const x = -0.35, z = -32.35, y = Y(x, z);
    const pts = [];
    for (let i = 0; i <= 90; i++) { const a = i * 0.33, rr = 0.06 + i * 0.0022; pts.push(new THREE.Vector3(x + Math.cos(a) * rr, y + 0.02 + (i % 30) * 0.0006, z + Math.sin(a) * rr)); }
    for (let i = 1; i <= 12; i++) pts.push(new THREE.Vector3(x + 0.26 + i * 0.07, Y(x + 0.26 + i * 0.07, z + Math.sin(i) * 0.05) + 0.015, z + Math.sin(i * 0.8) * 0.06));
    st.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.016, 5), new THREE.Matrix4(), ROPE, [0, 0, 2]);
    put('rope coil', x, z, 0.28);
  }

  // ---- cluster B (right beach): hull section with ribs, half sunk into the sand, pointing toward the person + 2 planks
  {
    const x = 3.4, z = -34.8, y = Y(x, z) - 0.30, a = toward(x, z) + 0.35;
    const base = M([x, y, z], [0.8, a, 0.22]);   // lying face down, tilted: curved outer side up, sunk more than half
    for (let k = 0; k < 6; k++) { // curved hull planks (arc) — one strip per plank
      const g = new THREE.BoxGeometry(2.6 - k * 0.12 - rnd() * 0.3, 0.035, 0.17, 10, 1, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const xx = p.getX(i); p.setY(i, p.getY(i) - xx * xx * 0.06); }
      g.computeVertexNormals();
      const ang = -0.25 + k * 0.2;
      st.add(g, new THREE.Matrix4().multiplyMatrices(base, M([0.05 * k, Math.sin(ang) * 0.9 + 0.5, Math.cos(ang) * 0.9 - 0.9], [ang - Math.PI / 2, 0, 0])), tone(k % 2 ? WOOD : WOOD_D, 0.85 + rnd() * 0.3));
    }
    for (let k = 0; k < 2; k++) { // a few broken ribs sticking out
      const pts = []; for (let i = 0; i <= 10; i++) { const ang = -0.45 + i * 0.13; pts.push(new THREE.Vector3(-1.0 + k * 0.62, Math.sin(ang) * 0.95 + 0.5, Math.cos(ang) * 0.95 - 0.9)); }
      st.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.045, 5), base, tone(WOOD_D, 0.8));
    }
    put('hull section', x, z, 1.25);
    const p1 = [2.0, -33.1], p2 = [4.7, -35.9];
    st.add(plank(rnd, 1.3), M([p1[0], Y(...p1) + 0.0, p1[1]], [0.05, toward(...p1), 0.04]), tone(WOOD, 1.05)); put('plank 1', p1[0], p1[1], 0.6);
    st.add(plank(rnd, 0.9, 0.18), M([p2[0], Y(...p2) + 0.0, p2[1]], [-0.08, toward(...p2) + 0.6, 0.1]), tone(WOOD, 0.9)); put('plank 2', p2[0], p2[1], 0.45);
  }

  // ---- cluster C (left of the fire): broken mast stuck at an angle + torn sail draped from the mast to the sand (sways in the wind) + guy rope
  {
    const bx = -5.6, bz = -36.6, by = Y(bx, bz);   // ~3,2 m from the fire: firelight only grazes it
    const lean = new THREE.Vector3(0.45, 1, 0.25).normalize(), L = 2.7, top = new THREE.Vector3(bx, by - 0.3, bz).addScaledVector(lean, L);
    const mast = new THREE.CylinderGeometry(0.06, 0.08, L, 8, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean);
    st.add(mast, new THREE.Matrix4().compose(new THREE.Vector3(bx, by - 0.3, bz).addScaledVector(lean, L / 2), q, new THREE.Vector3(1, 1, 1)), tone(WOOD_D, 1.1));
    // sail: 10 × 8 grid from the mast top down to the sand behind, sagging, torn edge (a few cells dropped)
    const anchor = new THREE.Vector3(bx - 1.3, 0, bz - 1.0); anchor.y = Y(anchor.x, anchor.z) + 0.02;
    const side = new THREE.Vector3(-0.35, 0, 0.94).normalize();
    const NU = 10, NV = 8, P = [], C = [], D = [], I = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV;
      const p = top.clone().lerp(anchor, v).addScaledVector(side, (u - 0.5) * (1.6 - 0.5 * v));
      p.y -= Math.sin(Math.PI * v) * 0.35 + Math.sin(Math.PI * u) * 0.1;
      if (v > 0.9) p.y = Math.max(p.y, Y(p.x, p.z) + 0.02);
      P.push(p.x, p.y, p.z);
      const dirt = 0.8 + 0.2 * Math.sin(u * 13 + v * 7) - v * 0.15;
      C.push(...tone(CANVAS, dirt)); D.push(Math.sin(Math.PI * v) * (0.6 + 0.4 * u), 0, 1);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      if ((i >= NU - 2 && j > 3 + (i % 2)) || (i === 0 && (j === 3 || j === 4)) || (j === NV - 1 && i > 5) || (i === 4 && j === 5) || (i === 7 && j === 2)) continue; // torn, holed
      const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; I.push(a, c, b, b, c, d);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); sg.setAttribute('aD', new THREE.Float32BufferAttribute(D, 3)); sg.setIndex(I); sg.computeVertexNormals();
    st.add(sg, new THREE.Matrix4(), (v, i) => [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]], (v, i) => [D[i * 3], D[i * 3 + 1], D[i * 3 + 2]]);
    const stay = [top.clone(), new THREE.Vector3(bx + 1.1, Y(bx + 1.1, bz + 0.6) + 0.02, bz + 0.6)];
    st.add(new THREE.TubeGeometry(new THREE.LineCurve3(stay[0], stay[1]), 1, 0.008, 4), new THREE.Matrix4(), ROPE, [0, 0, 2]);
    put('mast', bx, bz, 0.3, 'sail shelter'); put('torn sail', (bx + anchor.x) / 2, (bz + anchor.z) / 2, 0.75, 'sail shelter');
  }

  // ---- flotsam at the waterline (odd cluster of 3): plank, bottle, crate slat — bobbing with the shore waves
  const bob = [];
  const mkBob = (name, g, colr, x0, z0, r, d = [0, 1, 0]) => {
    const [x, z] = freeSpot(x0, z0, r, (px, pz) => { const s = G.shore.sample(px, pz).d; return s > 0.05 && s < 0.9; });
    const b = new Batch(); b.add(g, new THREE.Matrix4(), colr, d);
    bob.push({ name, geo: b.geometry(), x, z, r, ph: rnd() * 6.28, a: G.shore.sample(x, z).a, d: G.shore.sample(x, z).d, yaw: rnd() * 6.28 });
    put(name, x, z, r);
  };
  mkBob('drift plank', plank(rnd, 1.1, 0.19), tone(WOOD, 0.8), -3.5, -31.0, 0.55);
  mkBob('crate slat', plank(rnd, 0.6, 0.09, 0.02), tone(WOOD_D, 1), -6.4, -33.4, 0.32);
  { const pts = [[0.0, -0.13], [0.04, -0.13], [0.045, 0.04], [0.016, 0.09], [0.013, 0.14], [0.0, 0.14]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, 10); g.rotateZ(Math.PI / 2 - 0.25);
    mkBob('bottle', g, GLASS, 1.55, -30.75, 0.15, [0, 1, 3]); }

  // ---- shared material: wood grain, cloth swaying in the wind, wet in rain (and at the waterline), glossy glass
  const uni = { uTime: U.uTime, uWind: U.uWind, uWindT: U.uWindT, uWindDir: U.uWindDir, uWet: U.uWet, uClay: U.uClay, uNoise: U.uNoise, uGust: U.uGust };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = `uniform float uTime, uWind, uWindT, uGust; uniform vec2 uWindDir; attribute vec3 aD; varying vec3 vD; varying vec3 vPw;\n` + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vD = aD;
  // sail cloth billowing in the wind (integrated phase: no jerk when the wind changes)
  float fl = aD.x*(0.02 + 0.10*uWind*(0.7 + 0.6*uGust));
  transformed += vec3(uWindDir.x, 0.6, uWindDir.y)*fl*sin(2.1*uTime + 4.0*uWindT + position.x*3. + position.z*2.);
  vPw = (modelMatrix*vec4(transformed, 1.)).xyz;`);
    sh.fragmentShader = `uniform sampler2D uNoise; uniform float uWet, uClay; varying vec3 vD; varying vec3 vPw;\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float gr = texture(uNoise, vPw.xz*vec2(2.5, 0.35) + vPw.y*0.7).g;
  float wet = max(uWet, vD.y);
  if (vD.z < 0.5) diffuseColor.rgb *= 0.8 + 0.4*gr;                    // weathered wood grain
  else if (vD.z < 1.5) diffuseColor.rgb *= 0.9 + 0.2*texture(uNoise, vPw.xz*1.7).r; // stained, blotchy cloth
  diffuseColor.rgb *= mix(1., vD.z > 2.5 ? 1. : 0.55, wet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = vD.z > 2.5 ? 0.08 : mix(0.85, 0.35, max(uWet, vD.y)*(1. - uClay));`);
  };
  mat.customProgramCacheKey = () => 'debris';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });

  const root = new THREE.Group(); root.name = 'debris';
  const stat = new THREE.Mesh(st.geometry(), mat); stat.castShadow = stat.receiveShadow = true; stat.customDepthMaterial = depth;
  root.add(stat);
  const bobMeshes = bob.map((b) => { const m = new THREE.Mesh(b.geo, mat); m.castShadow = true; m.receiveShadow = true; m.userData = b; root.add(m); return m; });
  G.scene.add(root);
  G.debris = placed;

  const fract = (x) => x - Math.floor(x);
  return {
    reflect: [stat],
    update(t, dt, P) {
      const surf = U.uSurf.value;
      for (const m of bobMeshes) {
        const b = m.userData;
        // shore wave phase at the object (same formula as the shader: integrated phase + d/λ + 7a + …)
        const ph = P.surfPh + b.d / 11 + b.a * 7 + 0.22 * Math.sin(b.a * 6.2832 * 5) + 0.10 * Math.sin(b.a * 6.2832 * 13 + 1.3);
        const w = fract(ph), crest = Math.exp(-(((w - 0.5) * 2.2) ** 2) * 3);   // rises as the wave crest passes
        const amp = 0.03 + 0.12 * surf + 0.25 * Math.max(0, P.sea - 0.6);
        const ground = Y(b.x, b.z);
        const y = Math.max(ground + 0.02, 0.0) + amp * crest + 0.015 * Math.sin(t * 1.3 + b.ph);
        const drift = 0.25 * surf * (crest - 0.5);   // drifts in as the wave arrives, pulled out as it recedes
        m.position.set(b.x + drift * 0.6, y, b.z + drift);
        m.rotation.set(0.25 * amp * Math.sin(2 * Math.PI * w + b.ph) * 4, b.yaw + 0.15 * Math.sin(t * 0.21 + b.ph), 0.2 * amp * Math.cos(2 * Math.PI * w) * 4);
      }
    },
  };
}
