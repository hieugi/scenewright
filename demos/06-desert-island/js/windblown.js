// Objects blown in strong wind / storm (round 3): plausible sources — NOT from the palm canopies (palms do not shed fronds in this wind).
//  - Leaf bits, small twigs: spawned at the bushes / grass / vines on the island (positions from the 'bush' colliders + a few grass points), flying low
//    along the wind, tumbling, gradually falling; few and small, only when wind ≥ ~0,7.
//  - Blowing sand (sand spindrift): faint sand-coloured streaks just above the beach (0–0,5 m), running with the wind, only on dry sand.
// Wind foam streaks on the sea are already in the sea shader (sea.js). All motion is a function of t (integrated wind phase).
import * as THREE from 'three';
import { mulberry32 } from './procgen-core.js';
import { ISLAND } from './config.js';

export function build(G) {
  const U = G.uniforms, rnd = mulberry32(5150);
  const bushes = (G.colliders || []).filter((c) => c.name === 'bush');
  const src = bushes.map((b) => [b.x, b.z, b.r]);
  for (let i = 0; i < 6; i++) { const a = rnd() * 6.28, r = 4 + rnd() * 5; src.push([ISLAND.cx + Math.cos(a) * r, ISLAND.cz + Math.sin(a) * r, 0.3]); } // grass, vines
  // ---- leaf bits, twigs
  const NL = 48, pos = new Float32Array(NL * 3), seed = new Float32Array(NL * 4);
  for (let i = 0; i < NL; i++) {
    const [x, z, r] = src[i % src.length], a = rnd() * 6.28;
    const px = x + Math.cos(a) * r * 0.7, pz = z + Math.sin(a) * r * 0.7;
    pos.set([px, G.heightAt(px, pz) + 0.25 + rnd() * 0.4, pz], i * 3); seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); lg.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const uni = { uTime: U.uTime, uWind: U.uWind, uWindT: U.uWindT, uWindDir: U.uWindDir, uSkyIrr: U.uSkyIrr, uSunIrr: U.uSunIrr, uFogCol: U.uFogCol, uFogDen: U.uFogDen, uSandCol: U.uSandCol, uPx: { value: 1 } };
  const lm = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false,
    vertexShader: `uniform float uTime, uWind, uWindT, uPx; uniform vec2 uWindDir; attribute vec4 seed; varying float vA; varying float vD; varying float vTw;
void main(){
  float on = step(seed.w, smoothstep(0.68, 1.0, uWind));          // few: only some sources are active, increasing with wind
  float life = fract(0.16*uTime + 0.05*uWindT + seed.x);
  float dist = life*(9. + 10.*seed.y);
  vec3 p = position + vec3(uWindDir.x, 0., uWindDir.y)*dist + vec3(-uWindDir.y, 0., uWindDir.x)*(seed.z - .5)*2.5*life
         + vec3(0., 0.6*sin(life*9. + seed.z*6.)*life - 0.5*life*life, 0.);
  vec4 mv = viewMatrix*vec4(p, 1.); vD = -mv.z; gl_Position = projectionMatrix*mv;
  vTw = abs(sin(uTime*(7. + 5.*seed.y) + seed.x*40.));              // leaf tumbling: sometimes face-on, sometimes edge-on
  gl_PointSize = uPx*clamp(130./vD, 1.2, 4.)*(0.5 + 0.5*vTw)*on;
  vA = on*smoothstep(0., 0.1, life)*(1. - smoothstep(0.75, 1., life));
  if (on < 0.5) gl_Position = vec4(2., 2., 2., 1.);
}`,
    fragmentShader: `uniform vec3 uSkyIrr, uSunIrr, uFogCol; uniform float uFogDen; varying float vA; varying float vD; varying float vTw;
void main(){ vec2 q = gl_PointCoord - .5; if (abs(q.x*0.7 + q.y) > 0.2 || length(q) > 0.5) discard;
  vec3 c = mix(vec3(0.05, 0.09, 0.03), vec3(0.16, 0.12, 0.06), step(0.6, fract(vD*3.1)))*(uSkyIrr + uSunIrr*0.4)/3.14159; // green / dry brown
  float fd = vD*uFogDen; c = mix(c, uFogCol, 1. - exp(-fd*fd));
  gl_FragColor = vec4(c, vA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const leaves = new THREE.Points(lg, lm); leaves.frustumCulled = false; leaves.renderOrder = 6;

  // ---- blowing sand: faint streaks just above the dry sand, stretched along the wind
  const NS = 140, P = new Float32Array(NS * 4 * 3), C = new Float32Array(NS * 4 * 2), S = new Float32Array(NS * 4 * 4), I = [];
  let n = 0;
  for (let k = 0; n < NS && k < 4000; k++) {
    const a = rnd() * 6.28, r = rnd() * 11, x = ISLAND.cx + Math.cos(a) * r, z = ISLAND.cz + Math.sin(a) * r;
    if (G.shore.sample(x, z).d > -2.5) continue;                     // dry sand only
    const y = G.heightAt(x, z), s = [rnd(), rnd(), rnd(), rnd()];
    for (let c = 0; c < 4; c++) { P.set([x, y, z], (n * 4 + c) * 3); C.set([[0, -1], [1, -1], [1, 1], [0, 1]][c], (n * 4 + c) * 2); S.set(s, (n * 4 + c) * 4); }
    I.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3); n++;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(P.subarray(0, n * 12), 3)); sg.setAttribute('corner', new THREE.BufferAttribute(C.subarray(0, n * 8), 2));
  sg.setAttribute('seed', new THREE.BufferAttribute(S.subarray(0, n * 16), 4)); sg.setIndex(I);
  const sm = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime, uWind, uWindT; uniform vec2 uWindDir; attribute vec2 corner; attribute vec4 seed; varying vec2 vC; varying float vA; varying float vD;
void main(){
  float on = smoothstep(0.55, 0.9, uWind)*step(seed.w, 0.25 + 0.75*smoothstep(0.6, 1.0, uWind));
  float life = fract(0.35*uTime + 0.3*uWindT + seed.x);
  vec3 wd = vec3(uWindDir.x, 0., uWindDir.y);
  float len = 1.2 + 1.6*seed.y;
  vec3 p = position + wd*(life*4. + corner.x*len) + vec3(0., 0.03 + corner.y*(0.06 + 0.12*seed.z) + 0.15*seed.z, 0.);
  vec4 mv = viewMatrix*vec4(p, 1.); vD = -mv.z; gl_Position = projectionMatrix*mv;
  vC = corner; vA = on*sin(3.14159*life);
}`,
    fragmentShader: `uniform vec3 uSandCol, uSkyIrr, uSunIrr, uFogCol; uniform float uFogDen; varying vec2 vC; varying float vA; varying float vD;
void main(){
  float a = vA*(1. - abs(vC.y))*sin(3.14159*vC.x)*0.22;
  vec3 c = uSandCol*(uSkyIrr + uSunIrr*0.5)/3.14159;
  float fd = vD*uFogDen; c = mix(c, uFogCol, 1. - exp(-fd*fd));
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const sand = new THREE.Mesh(sg, sm); sand.frustumCulled = false; sand.renderOrder = 5;
  const root = new THREE.Group(); root.name = 'windblown'; root.add(leaves, sand); G.scene.add(root);
  return {
    update(t, dt, P) {
      const on = P.wind > 0.55 && !G.clay;
      root.visible = on;
      uni.uPx.value = G.renderer.getPixelRatio() * Math.max(0.6, G.renderer.domElement.height / 1080) * 1.4;
    },
  };
}
