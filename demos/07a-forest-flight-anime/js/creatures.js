// Passing creatures, all functions of t on a schedule along the flight path (flight.ensureCreatures):
// - deer (1–3): grazing beside the flight path, look up as the bird approaches, then bolt along a lane kept clear (never through trees);
// - birds (round 4): 5 species by zone (sparrow, large dark bird, heron, kingfisher, swallow) × 10 appearance patterns (crossing, chasing, arcing flock,
//   overtaking from behind the camera, flying toward the camera then turning, perched then taking off, high through canopy gaps, circling, gliding over water, skimming the stream);
//   trajectories are pure functions (flight.birdAt), each encounter drawn from its own stream, never the same pattern twice in a row;
// - butterflies: around flower patches in meadows, a few in forest sun dapples; fluttering wings.
// One InstancedMesh per kind (1 draw call); joint/wing motion in the vertex shader, root positions computed on the CPU (a few dozen).
import * as THREE from 'three';
import { COMMON } from './shaders.js';
import { Builder } from './geom.js';
import { hashI, mulberry32, smoothstep, clamp, TAU } from './core.js';
import { CHUNK } from './flight.js';

const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L]; };
// ellipsoid with a bone (aMat.x = bone id, aAO used as extra brightness) + bone pivot (uv = pivot y,z)
function ell(B, cx, cy, cz, rx, ry, rz, col, bone, py, pz, seg = 10, rings = 7, colBelly = null) {
  const base = B.p.length / 3;
  for (let k = 0; k <= rings; k++) {
    const v = k / rings, th = v * Math.PI, sy = Math.cos(th), sr = Math.sin(th);
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * TAU, x = Math.cos(a) * sr, z = Math.sin(a) * sr, n = norm(x / rx, sy / ry, z / rz);
      const c = colBelly && sy < -0.25 ? colBelly : col;
      B.v(cx + x * rx, cy + sy * ry, cz + z * rz, n[0], n[1], n[2], c, bone, 0, 1, py, pz);
    }
  }
  for (let k = 0; k < rings; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, b, b + 1, a + 1); }
}
function limb(B, x, y0, z0, y1, z1, r0, r1, col, bone, seg = 6) { // tapered cylinder from (y0,z0) down to (y1,z1), rotating about the top
  const base = B.p.length / 3;
  for (let k = 0; k <= 2; k++) { const t = k / 2, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t, r = r0 + (r1 - r0) * t;
    for (let i = 0; i <= seg; i++) { const a = i / seg * TAU; B.v(x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), k === 2 ? [0.12, 0.09, 0.07] : col, bone, 0, 1, y0, z0); } }
  for (let k = 0; k < 2; k++) for (let i = 0; i < seg; i++) { const a = base + k * (seg + 1) + i, b = a + seg + 1; B.quad(a, a + 1, b + 1, b); }
}

function deerGeometry() {
  const B = new Builder(), fur = [0.74, 0.42, 0.17], belly = [0.92, 0.82, 0.64], dark = [0.15, 0.1, 0.08]; // cartoon orange-brown, easy to see
  ell(B, 0, 1.0, 0, 0.24, 0.27, 0.62, fur, 0, 0, 0, 12, 8, belly);           // body (along +z)
  ell(B, 0, 1.08, 0.5, 0.2, 0.25, 0.25, fur, 0, 0, 0, 10, 6, belly);         // chest
  // neck + head: bone 5, rotating about the shoulders (y 1.15, z 0.45)
  limb(B, 0, 1.15, 0.5, 1.6, 0.78, 0.13, 0.08, fur, 5, 8);
  ell(B, 0, 1.66, 0.86, 0.09, 0.1, 0.2, fur, 5, 1.15, 0.5, 9, 6, belly);
  ell(B, 0, 1.6, 1.04, 0.045, 0.045, 0.05, dark, 5, 1.15, 0.5, 6, 4);        // nose
  for (const sx of [-1, 1]) { const b0 = B.p.length / 3; // tai
    B.v(sx * 0.05, 1.74, 0.8, sx, 0.3, 0, fur, 5, 0, 1, 1.15, 0.5); B.v(sx * 0.2, 1.86, 0.74, sx, 0.3, 0, fur, 5, 0, 1, 1.15, 0.5); B.v(sx * 0.08, 1.72, 0.72, sx, 0.3, 0, fur, 5, 0, 1, 1.15, 0.5);
    B.tri(b0, b0 + 1, b0 + 2); B.tri(b0, b0 + 2, b0 + 1); }
  // legs: 1 front left, 2 front right, 3 rear left, 4 rear right
  limb(B, -0.13, 0.95, 0.42, 0.0, 0.46, 0.07, 0.035, fur, 1); limb(B, 0.13, 0.95, 0.42, 0.0, 0.46, 0.07, 0.035, fur, 2);
  limb(B, -0.14, 1.0, -0.42, 0.0, -0.48, 0.09, 0.035, fur, 3); limb(B, 0.14, 1.0, -0.42, 0.0, -0.48, 0.09, 0.035, fur, 4);
  ell(B, 0, 1.12, -0.64, 0.06, 0.1, 0.06, [0.92, 0.9, 0.86], 6, 1.15, -0.6, 6, 4);   // white tail
  const g = B.geometry(); g.computeBoundingSphere(); g.boundingSphere.radius = 3; return g;
}
function birdGeometry() {
  const B = new Builder(), back = [0.16, 0.12, 0.1], belly = [0.45, 0.36, 0.28]; // clear dark silhouette against the bright haze
  ell(B, 0, 0, 0, 0.045, 0.045, 0.11, back, 0, 0, 0, 8, 5, belly);
  ell(B, 0, 0.02, 0.1, 0.035, 0.035, 0.04, back, 0, 0, 0, 6, 4);
  for (const sd of [-1, 1]) { const b0 = B.p.length / 3; // wings: 2-segment card, bone 1 = left, 2 = right
    B.v(sd * 0.03, 0.01, 0.05, 0, 1, 0, back, sd < 0 ? 1 : 2, 0, 1, 0, 0.0); B.v(sd * 0.03, 0.01, -0.05, 0, 1, 0, back, sd < 0 ? 1 : 2, 0, 1, 0, 0.0);
    B.v(sd * 0.2, 0.01, -0.02, 0, 1, 0, [0.25, 0.2, 0.15], sd < 0 ? 1 : 2, 1, 1, 0, 0); B.v(sd * 0.17, 0.01, 0.04, 0, 1, 0, back, sd < 0 ? 1 : 2, 1, 1, 0, 0);
    B.quad(b0, b0 + 1, b0 + 2, b0 + 3); }
  const b1 = B.p.length / 3; // tail
  B.v(-0.02, 0, -0.1, 0, 1, 0, back, 0); B.v(0.02, 0, -0.1, 0, 1, 0, back, 0); B.v(0.04, -0.01, -0.2, 0, 1, 0, back, 0); B.v(-0.04, -0.01, -0.2, 0, 1, 0, back, 0); B.quad(b1, b1 + 1, b1 + 2, b1 + 3);
  const g = B.geometry(); g.computeBoundingSphere(); g.boundingSphere.radius = 1; return g;
}
function butterflyGeometry() {
  const B = new Builder();
  for (const sd of [-1, 1]) for (const fore of [1, 0]) { const b0 = B.p.length / 3, z0 = fore ? 0.0 : -0.005, z1 = fore ? 0.035 : -0.03;
    B.v(0, 0, z0, 0, 1, 0, [1, 1, 1], sd < 0 ? 1 : 2, 0, 1, 0, fore); B.v(sd * 0.05, 0, z1, 0, 1, 0, [1, 1, 1], sd < 0 ? 1 : 2, 1, 1, 1, fore);
    B.v(sd * 0.045, 0, (z0 + z1) / 2 + (fore ? -0.03 : 0.0), 0, 1, 0, [1, 1, 1], sd < 0 ? 1 : 2, 1, 1, 1, fore);
    B.tri(b0, b0 + 1, b0 + 2); }
  const b1 = B.p.length / 3; B.v(-0.004, 0, 0.02, 0, 1, 0, [0.1, 0.08, 0.06], 0); B.v(0.004, 0, 0.02, 0, 1, 0, [0.1, 0.08, 0.06], 0); B.v(0, 0, -0.03, 0, 1, 0, [0.1, 0.08, 0.06], 0); B.tri(b1, b1 + 1, b1 + 2);
  const g = B.geometry(); g.computeBoundingSphere(); g.boundingSphere.radius = 1; return g;
}

function creatureMaterial(U, kind) {
  // instanceColor: deer (run phase, run amount, head down), bird (phase, 0, 0), butterfly (phase, color, 0)
  const vs = /* glsl */`${COMMON}
  attribute vec2 aMat; attribute float aAO;
  varying vec3 vWP, vN, vCol; varying float vBone; varying vec2 vUV; varying vec3 vI;
  mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
  void main() {
    vec3 p = position, n = normal; float b = aMat.x; vec3 I = instanceColor;
    ${kind === 'deer' ? `
    vec3 piv = vec3(0.0, uv.x, uv.y);
    float ph = I.x, run = I.y, head = I.z;
    if (b > 0.5 && b < 4.5) {
      float off = b < 2.5 ? 0.0 : 3.14159; off += (b == 2.0 || b == 4.0) ? 0.35 : 0.0;
      float a = run * 0.75 * sin(ph + off) + (1.0 - run) * 0.04 * sin(ph * 0.2 + b);
      mat3 R = rotX(a); p = R * (p - piv) + piv; n = R * n;
    } else if (b > 4.5 && b < 5.5) {
      float a = head * 1.15 + 0.05 * sin(ph * 0.5) * (1.0 - run) * head - run * 0.25;
      mat3 R = rotX(a); p = R * (p - piv) + piv; n = R * n;
    } else if (b > 5.5) { mat3 R = rotX(-0.6 - run * 0.5); p = R * (p - piv) + piv; }
    p.y += run * 0.07 * abs(sin(ph));
    ` : kind === 'bird' ? `
    // species (I.y·8): 0 sparrow 11 Hz flaps then folds, bobbing, 1 large dark bird 4 Hz, 2 heron 2 Hz mostly gliding, 3 kingfisher 14 Hz continuous, 4 swallow 8 Hz
    // with glides; I.z = 1: perched (wings folded against the body). All frequencies are multiples of 1/240 Hz (TW) ⇒ seamless at the time wrap.
    int spc = int(I.y * 8.0 + 0.1);
    float fq = spc == 0 ? 2640.0 : spc == 1 ? 960.0 : spc == 2 ? 480.0 : spc == 3 ? 3360.0 : 1920.0;
    float gl = spc == 0 ? 0.25 : spc == 1 ? 0.6 : spc == 2 ? -0.1 : spc == 3 ? 1.5 : 0.1;
    float gfq = spc == 2 ? 120.0 : spc == 4 ? 240.0 : 360.0;
    if (b > 0.5) { float sd = b < 1.5 ? -1.0 : 1.0;
      float glide = smoothstep(gl - 0.2, gl + 0.2, sin(uTime * TW * gfq + I.x * 6.283));
      float a = mix(0.9 * sin(uTime * TW * fq + I.x * 31.0), spc == 0 ? -0.5 : 0.1, glide) * aMat.y;
      if (I.z > 0.5) a = -1.25 * aMat.y; // perched: wings folded
      mat3 R = rotZ(sd * a); p = R * p; n = R * n; }
    ` : `
    if (b > 0.5) { float sd = b < 1.5 ? -1.0 : 1.0;
      float a = 0.25 + 1.05 * abs(sin(uTime * TW * 1920.0 + I.x * 17.0));
      mat3 R = rotZ(sd * a); p = R * p; n = R * n; }
    `}
    vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vWP = wp.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * n); vCol = color; vBone = b; vUV = uv; vI = I;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
  const fs = /* glsl */`${COMMON}
  varying vec3 vWP, vN, vCol; varying float vBone; varying vec2 vUV; varying vec3 vI;
  void main() {
    vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPos - vWP);
    vec3 alb = vCol;
    ${kind === 'butterfly' ? `
    if (vBone > 0.5) { // wing: color per individual, dark rim, bright spots
      float k = floor(vI.y * 4.0);
      vec3 c = k < 1.0 ? vec3(0.95, 0.5, 0.1) : k < 2.0 ? vec3(0.96, 0.94, 0.86) : k < 3.0 ? vec3(0.98, 0.82, 0.2) : vec3(0.35, 0.55, 0.95);
      float edge = smoothstep(0.75, 0.95, vUV.x);
      alb = mix(c, vec3(0.12, 0.08, 0.05), edge * 0.85);
    }` : ''}
    ${kind === 'bird' ? `{ int spc = int(vI.y * 8.0 + 0.1); bool belly = vCol.r > 0.3;
      vec3 bk = spc == 0 ? vec3(0.36, 0.22, 0.12) : spc == 1 ? vec3(0.06, 0.06, 0.07) : spc == 2 ? vec3(0.86, 0.86, 0.82) : spc == 3 ? vec3(0.05, 0.35, 0.55) : vec3(0.06, 0.08, 0.16);
      vec3 bl = spc == 0 ? vec3(0.66, 0.55, 0.4) : spc == 1 ? vec3(0.12, 0.11, 0.11) : spc == 2 ? vec3(0.92, 0.92, 0.9) : spc == 3 ? vec3(0.85, 0.45, 0.15) : vec3(0.88, 0.84, 0.78);
      alb = belly ? bl : bk; }` : ''}
    alb = clayAlb(alb);
    vec4 at = atlasAt(vWP.xz);
    vec3 c = toon(alb, N, V, mix(visBand(at.r), 1.0, ${kind === 'deer' ? '0.45' : '0.5'}), 1.0, 1.4, 0.2);
    gl_FragColor = vec4(applyFog(c, vWP), 1.0);
  }`;
  return new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, fragmentShader: fs, vertexColors: true, side: kind === 'deer' ? THREE.FrontSide : THREE.DoubleSide });
}

export function buildCreatures(G) {
  const { scene, U, F } = G;
  const mk = (geo, kind, cap) => { const m = new THREE.InstancedMesh(geo, creatureMaterial(U, kind), cap); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.count = 0; m.frustumCulled = false; scene.add(m); return m; };
  const deer = mk(deerGeometry(), 'deer', 6), birds = mk(birdGeometry(), 'bird', 24), flies = mk(butterflyGeometry(), 'butterfly', 48);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
  const near = [], bo = {}, st = { deer: 0, birds: 0, butterflies: 0, sightings: 0 };
  let origin = [0, 0];
  const world = () => G.world;
  return {
    rebase(ox, oz) { origin = [ox, oz]; },
    stats() { return { ...st }; },
    update(t, pose) {
      const s = pose.s;
      F.creaturesNear(s - 120, s + 260, near);
      let nd = 0, nb = 0;
      for (const c of near) {
        const tc = F.tAtS(c.s), L = c.lane;
        if (c.kind === 'deer') {
          if (t < tc - 11 || t > tc + 7) continue;
          const r = mulberry32(c.rnd ^ 0x9e37);
          for (let i = 0; i < c.n && nd < 6; i++) {
            const lag = i * (0.25 + 0.3 * r()), ox = (r() - 0.5) * 4, oz = (r() - 0.5) * 4;
            const tRun = tc - 2.4 + lag, tau = t - tRun;
            // run distance: uniform acceleration over 0.8 s then 7.5 m/s; leg phase proportional to distance (∫ω dt) ⇒ no jerk
            const d = tau <= 0 ? 0 : tau < 0.8 ? 7.5 * tau * tau / 1.6 : 7.5 * 0.4 + 7.5 * (tau - 0.8);
            const run = smoothstep(0, 0.5, tau);
            const head = tau > -0.8 ? 0 : t < tc - 4.0 - lag ? 1 : 1 - smoothstep(tc - 4.0 - lag, tc - 3.2 - lag, t);
            const x = L.x0 + ox * 0.8 + L.dx * d, z = L.z0 + oz * 0.8 + L.dz * d;
            const y = F.ground(x, z);
            const face = run > 0 ? Math.atan2(L.dx, L.dz) : L.face + i * 0.7;
            const faceBlend = smoothstep(0, 0.35, tau), yaw = face * (run > 0 ? 1 : 1);
            const yaw0 = L.face + i * 0.7, yaw1 = Math.atan2(L.dx, L.dz); let dy = yaw1 - yaw0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            E.set(0, tau > 0 ? yaw0 + dy * faceBlend : yaw0, 0, 'YXZ'); Q.setFromEuler(E);
            P.set(x - origin[0], y, z - origin[1]); S.setScalar(1.12 + 0.15 * r()); M.compose(P, Q, S); deer.setMatrixAt(nd, M);
            const ph = tau > 0 ? (d / 7.5) * TAU * 2.4 : (t * 1.3) % (TAU * 10); // period 10·2π divides every standing-motion frequency
            C.setRGB(ph, run, head); deer.setColorAt(nd, C); nd++;
          }
          st.deer++;
        } else {
          if (t < c.tStart - 10 || t > c.tEnd) continue;
          const SC = [2.0, 3.6, 5.5, 1.7, 2.1][c.species];
          for (let i = 0; i < c.n && nb < 24; i++) {
            const o = F.birdAt(c, i, t, bo); if (!o) continue;
            E.set(o.pitch, o.yaw, 0, 'YXZ'); Q.setFromEuler(E);
            P.set(o.x - origin[0], o.y, o.z - origin[1]); S.setScalar(SC * (0.92 + 0.16 * ((c.rnd >> (i * 3)) & 7) / 7)); M.compose(P, Q, S); birds.setMatrixAt(nb, M);
            C.setRGB((c.rnd % 997) / 997 + i * 0.37, c.species / 8 + 0.01, o.fold); birds.setColorAt(nb, C); nb++;
          }
          st.birds++;
        }
      }
      // butterflies: anchored to flowers (meadow) or sunny fern spots (forest) in loaded chunks; take the anchors near the camera
      const W = world(); const anchors = [];
      if (W) {
        const cx = Math.floor(pose.cam[0] / CHUNK), cz = Math.floor(pose.cam[2] / CHUNK);
        for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
          const sl = W.live.get((cx + i) + ',' + (cz + k)); if (!sl || !sl.C) continue;
          if (!sl.C.flyAnchors) { // computed once per chunk (deterministic per chunk)
            const A = []; const fl = sl.C.flowers;
            for (let j = 0; j < fl.length; j += 5) if (hashI(j, sl.cx, sl.cz, 71) % 100 < 12) A.push([fl[j].x, fl[j].y, fl[j].z, hashI(j, sl.cx, sl.cz, 72)]);
            const fe = sl.C.ferns; for (let j = 0; j < fe.length; j += 7) if (hashI(j, sl.cx, sl.cz, 73) % 1000 < 12) A.push([fe[j].x, fe[j].y + 0.4, fe[j].z, hashI(j, sl.cx, sl.cz, 74)]);
            sl.C.flyAnchors = A;
          }
          for (const a of sl.C.flyAnchors) { const d = Math.hypot(a[0] - pose.cam[0], a[2] - pose.cam[2]); if (d < 55) anchors.push([d, a]); }
        }
      }
      anchors.sort((a, b) => a[0] - b[0]);
      let nf = 0;
      for (const [, a] of anchors) {
        if (nf >= 48) break;
        const r = mulberry32(a[3]), k = 1 + (r() < 0.4 ? 1 : 0);
        for (let j = 0; j < k && nf < 48; j++) {
          const p1 = TAU * r(), p2 = TAU * r(), p3 = TAU * r(), sp = 0.6 + 0.5 * r(), R = 0.7 + 1.2 * r();
          const tt = t * sp;
          const x = a[0] + R * Math.sin(tt * 0.71 + p1) + 0.3 * Math.sin(tt * 2.3 + p2);
          const z = a[2] + R * Math.sin(tt * 0.53 + p3) + 0.3 * Math.cos(tt * 1.9 + p1);
          const y = a[1] + 0.55 + 0.35 * Math.sin(tt * 1.3 + p2) + 0.12 * Math.sin(tt * 5.1 + p3);
          const vx = R * 0.71 * Math.cos(tt * 0.71 + p1), vz = R * 0.53 * Math.cos(tt * 0.53 + p3);
          E.set(0, Math.atan2(vx, vz), 0, 'YXZ'); Q.setFromEuler(E);
          P.set(x - origin[0], y, z - origin[1]); S.setScalar(2.6); M.compose(P, Q, S); flies.setMatrixAt(nf, M);
          C.setRGB(r(), r(), 0); flies.setColorAt(nf, C); nf++;
        }
      }
      for (const [m, n] of [[deer, nd], [birds, nb], [flies, nf]]) { m.count = n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.visible = n > 0; }
      st.butterflies = nf; st.deerNow = nd; st.birdsNow = nb;
    },
  };
}
