// Campfire: stone ring + driftwood; flames are particles with noise in the shader, colour by temperature (core near white → yellow →
// orange → red at the tips); soft smoke (fades on touching the sand); embers; point light flickering with low-frequency noise 2–8 Hz (not
// per-frame random). Every particle is a function of t (lifecycle fract(t·speed + seed)), no CPU simulation.
// State table (variants.js): night burning; dawn glowing embers + smoke column; noon out (ash); sunset/dusk freshly lit;
// wind: leans with the wind, flickers faster, embers fly; rain/storm: dies over a few seconds, steam puff, then thin smoke.
import * as THREE from 'three';
import { FIRE, WIND_DIR } from './config.js';
import { kelvinToRGB } from './light-units.js';
import { mulberry32 } from './procgen-core.js';
import { COMMON } from './glsl.js';
import { smoothRock } from './rock.js';

const h1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const vn = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return h1(i) * (1 - u) + h1(i + 1) * u; };

function rockGeo(rnd, r) {
  // keep the outer random sequence identical to the old version (it consumed one rnd() per vertex of a detail-1
  // non-indexed icosahedron = 240 calls), so the firewood placed after the rocks does not move
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  for (let i = 3; i < 240; i++) rnd();
  const g = smoothRock(r, 0.65, ph, 3);
  const sh = g.userData.shade, out = g.toNonIndexed();
  const idx = g.index.array, s2 = new Float32Array(idx.length); for (let i = 0; i < idx.length; i++) s2[i] = sh[idx[i]];
  out.userData.shade = s2;
  return out;
}

function buildStructure(G, base) {
  const rnd = mulberry32(77);
  const geos = [];
  // ring of coral / grey stones, half sunk into the sand
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + rnd() * 0.3, r = 0.44 + rnd() * 0.06;
    const g = rockGeo(rnd, 0.09 + rnd() * 0.05);
    g.rotateY(rnd() * 6); g.translate(Math.cos(a) * r, 0.02, Math.sin(a) * r);
    const c = 0.30 + rnd() * 0.12; const col = new Float32Array(g.attributes.position.count * 3).fill(0);
    const gp = g.attributes.position;
    for (let k = 0, vI = 0; k < col.length; k += 3, vI++) {
      // weathered grey coral rock; soot on the side facing the fire, lighter salt-bleached top
      const x = gp.getX(vI), y = gp.getY(vI), z = gp.getZ(vI);
      const inward = Math.max(0, 1 - Math.hypot(x, z) / (r + 0.02));
      const n = 0.85 + 0.3 * Math.sin(x * 61 + z * 47) * Math.sin(y * 53 + x * 29);
      const cc = c * n * (1 - 0.6 * inward) * (1 + 0.15 * Math.max(0, y) / 0.08) * (g.userData.shade ? g.userData.shade[vI] : 1);
      col[k] = cc * 0.95; col[k + 1] = cc * 0.92; col[k + 2] = cc * 0.86;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // ring stones do not glow (a uniform glow showed the firewood's crack pattern as a checkerboard on smooth stones)
    g.setAttribute('aHot', new THREE.BufferAttribute(new Float32Array(gp.count), 1));
    geos.push(g.index ? g.toNonIndexed() : g);
  }
  // driftwood logs stacked together (burning ends in the middle)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rnd() * 0.4, len = 0.75 + rnd() * 0.25;
    // round 4 (critic: "clean cylinders with flat cut ends"): branch pieces with bark bumps, the burning end burnt
    // thin and rounded (not a saw cut), charred black with glowing cracks toward the centre
    const g = new THREE.CylinderGeometry(0.035, 0.05, len, 9, 10, false);
    { const pp = g.attributes.position;
      for (let k = 0; k < pp.count; k++) {
        const y = pp.getY(k), v = y / len + 0.5;                          // 0 outer end … 1 burning end
        const burn = Math.pow(Math.max(0, (v - 0.55) / 0.45), 1.6);
        const ang = Math.atan2(pp.getZ(k), pp.getX(k));
        const bark = 1 + 0.08 * Math.sin(ang * 3 + v * 23 + i) * Math.sin(v * 41 + i * 2);
        const sc = bark * (1 - 0.3 * burn) * (v > 0.97 ? 0.75 : 1) * (v < 0.02 ? 0.85 : 1);
        pp.setX(k, pp.getX(k) * sc); pp.setZ(k, pp.getZ(k) * sc);
      }
      g.computeVertexNormals(); }
    g.translate(0, len / 2, 0); g.rotateZ(-1.25 + rnd() * 0.15); g.rotateY(a); g.translate(Math.cos(a) * -0.05, 0.03, Math.sin(a) * 0.05);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), hot = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) {
      const d = Math.hypot(p.getX(k), p.getZ(k));
      const ch = Math.max(0, 1 - d / 0.36); // near the centre: charred black, embers
      const w = 0.36 * (1 - ch * 0.93) * (0.85 + 0.15 * Math.sin(k * 7.1));
      col[k * 3] = w; col[k * 3 + 1] = w * 0.9; col[k * 3 + 2] = w * 0.78; hot[k] = Math.min(1, ch * 1.25);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aHot', new THREE.BufferAttribute(hot, 1));
    geos.push(g.index ? g.toNonIndexed() : g);
  }
  const merged = mergeSimple(geos);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const U = G.uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uEmberCol: U.uEmberCol, uTime: U.uTime, uClay: U.uClay, uWet: U.uWet });
    sh.vertexShader = 'attribute float aHot; varying float vHot; varying vec3 vP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHot = aHot; vP = position;');
    sh.fragmentShader = 'uniform vec3 uEmberCol; uniform float uTime, uClay, uWet; varying float vHot; varying vec3 vP;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(1., 0.6, uWet); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18), uClay);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float fl = 0.6 + 0.4*sin(uTime*2.3 + vP.x*40.)*sin(uTime*1.7 + vP.z*37.);
  float crk = smoothstep(0.3, 0.9, sin(vP.x*90.)*sin(vP.y*70.)*sin(vP.z*80.)*0.5 + 0.5);
  totalEmissiveRadiance += uEmberCol*vHot*vHot*(0.35 + 0.65*crk)*fl*(1. - uClay);`);
  };
  const m = new THREE.Mesh(merged, mat);
  m.position.copy(base); m.castShadow = m.receiveShadow = true;
  return m;
}

function mergeSimple(geos) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color', 'aHot']) {
    const size = geos[0].attributes[name].itemSize; let n = 0;
    for (const g of geos) n += g.attributes[name].count * size;
    const arr = new Float32Array(n); let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

function particles(n, seedName) {
  const rnd = mulberry32(seedName);
  const corner = new Float32Array(n * 4 * 2), seed = new Float32Array(n * 4 * 4), idx = [];
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < n; i++) {
    const s = [rnd(), rnd(), rnd(), rnd()];
    for (let k = 0; k < 4; k++) { corner.set(C[k], (i * 4 + k) * 2); seed.set(s, (i * 4 + k) * 4); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
  g.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  g.setIndex(idx);
  return g;
}

const PART_VS_HEAD = /* glsl */`
attribute vec2 corner; attribute vec4 seed;
uniform vec3 uBase; uniform vec2 uLean; uniform float uWind, uWindT;
vec3 camRight(){ return vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); }
vec3 camUp(){ return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
`;

export function build(G) {
  const U = G.uniforms;
  const base = new THREE.Vector3(FIRE.x, G.heightAt(FIRE.x, FIRE.z) - 0.03, FIRE.z);
  const root = new THREE.Group(); root.name = 'fire';
  const structure = buildStructure(G, base); root.add(structure);
  G.aoSpots.push({ x: FIRE.x, z: FIRE.z, r: 0.6, k: 0.2 });
  (G.colliders || (G.colliders = [])).push({ name: 'campfire', x: FIRE.x, z: FIRE.z, r: 0.6 });
  const PU = {
    uBase: { value: base }, uLean: { value: new THREE.Vector2() }, uWind: U.uWind, uWindT: U.uWindT,
    uFlame: { value: 0 }, uFlameI: { value: 1 }, uSmoke: { value: 0 }, uSteam: { value: 0 }, uEmbers: { value: 0 },
    uSmokeCol: { value: new THREE.Color() }, uGlowCol: { value: new THREE.Color() }, uFlick: { value: 1 }, uPx: { value: 1 },
  };
  const uni = Object.assign({}, U, PU);

  // --- flames (additive)
  const NF = 64;
  const flameMat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`${COMMON}${PART_VS_HEAD}
uniform float uFlame, uFlick;
varying vec2 vC; varying float vLife; varying float vT; varying vec4 vS;
void main(){
  float life = fract((1.5 + seed.y*0.9)*0.42*(uTime + 0.7*uWindT) + seed.x);  // integrated phase: speed 1 + 0,7·wind
  float H = 0.10 + 0.50*uFlame;
  float h = life*H;
  vec2 off = (seed.zw - .5)*0.34*(1. - life*0.7)*(0.5 + 0.5*uFlame);
  off += vec2(sin(uTime*7.1 + seed.x*40.), cos(uTime*6.3 + seed.y*33.))*0.035*life;
  vec3 p = uBase + vec3(off.x, 0.05 + h, off.y);
  p.xz += uLean*pow(h, 1.3);
  float size = (0.13 + 0.12*seed.z)*(1. - life*0.5)*(0.55 + 0.6*uFlame);
  if (uFlame < 0.02) size = 0.;
  p += camRight()*corner.x*size*0.5 + camUp()*corner.y*size;
  vC = corner; vLife = life; vS = seed;
  vT = (1. - life)*(1. - length(seed.zw - .5)*1.2);
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
}`,
    fragmentShader: /* glsl */`${COMMON}
uniform float uFlameI, uFlame;
varying vec2 vC; varying float vLife; varying float vT; varying vec4 vS;
vec3 heat(float T){ // colour by temperature: deep red → orange → yellow → ivory white
  vec3 c = mix(vec3(0.55, 0.06, 0.01), vec3(1.0, 0.32, 0.04), ss(0.0, 0.35, T));
  c = mix(c, vec3(1.0, 0.62, 0.18), ss(0.3, 0.65, T));
  return mix(c, vec3(1.0, 0.88, 0.62), ss(0.65, 1.0, T));
}
void main(){
  vec2 q = vC; q.y = q.y*0.9 + 0.1;
  float r = length(q*vec2(1., 0.8));
  float n = texture(uNoise, vec2(vC.x*0.12 + vS.x, vC.y*0.14 - uTime*0.45*(0.8 + vS.y))).r;
  float dens = ss(1.0, 0.25, r + (n - .5)*0.9)*ss(1.0, 0.75, vLife)*ss(0.0, 0.08, vLife);
  dens *= ss(1.0, 0.6, max(abs(vC.x), abs(vC.y)));   // falls to 0 before the quad edge: no straight stair-stepped edge in close-ups
  float T = clamp(vT*(0.75 + 0.5*n), 0., 1.);
  vec3 col = heat(T)*dens*uFlameI*(0.25 + 0.6*T);
  gl_FragColor = vec4(col*(1. - uClay), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const flames = new THREE.Mesh(particles(NF, 101), flameMat);
  flames.frustumCulled = false; flames.renderOrder = 4; root.add(flames);

  // --- fake glow (instead of bloom) around the flames
  const glowMat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`${PART_VS_HEAD}
varying vec2 vC;
void main(){ vC = corner; vec3 p = uBase + vec3(uLean.x*0.15, 0.35, uLean.y*0.15) + camRight()*corner.x*1.3 + camUp()*corner.y*1.3;
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
    fragmentShader: /* glsl */`uniform vec3 uGlowCol; varying vec2 vC;
void main(){ float r = length(vC); float g = exp(-r*r*5.)*0.6 + exp(-r*r*40.)*0.6; gl_FragColor = vec4(uGlowCol*g*step(r, 1.), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const glow = new THREE.Mesh(particles(1, 5), glowMat); glow.frustumCulled = false; glow.renderOrder = 5; root.add(glow);

  // --- smoke (alpha blended), fades on touching the sand
  const NS = 40;
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`${COMMON}${PART_VS_HEAD}
uniform float uSmoke, uSteam;
varying vec2 vC; varying float vLife; varying vec4 vS; varying vec3 vW;
void main(){
  float life = fract(0.075*(uTime + 0.8*uWindT) + seed.x);
  float H = 6.5*(1. - 0.55*uWind);
  float h = 0.25 + life*H;
  vec3 p = uBase + vec3((seed.z - .5)*0.25, h, (seed.w - .5)*0.25);
  p.xz += uLean*(h*1.1 + h*h*0.18)*1.2;
  p.x += sin(uTime*0.4 + seed.y*20. + life*5.)*0.35*life;
  p.z += cos(uTime*0.33 + seed.z*20. + life*4.)*0.35*life;
  float size = (0.25 + 1.9*life)*(0.8 + 0.4*seed.y)*(1. + 0.6*uWind);
  if (uSmoke + uSteam < 0.01) size = 0.;
  vec3 w = p + camRight()*corner.x*size + camUp()*corner.y*size;
  vC = corner; vLife = life; vS = seed; vW = w;
  gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.);
}`,
    fragmentShader: /* glsl */`${COMMON}
uniform float uSmoke, uSteam;
uniform vec3 uSmokeCol, uGlowCol, uBase;
uniform vec3 uFogCol; uniform float uFogDen;
varying vec2 vC; varying float vLife; varying vec4 vS; varying vec3 vW;
void main(){
  float r = length(vC);
  float n = texture(uNoise, vC*0.18 + vS.xy + vec2(0., -vLife*0.4)).r;
  float a = ss(1.0, 0.1, r + (n - .5)*0.8);
  float k = uSmoke*0.20 + uSteam*0.30;
  a *= k*ss(0.0, 0.12, vLife)*pow(1. - vLife, 1.4);
  a *= ss(0.0, 0.35, vW.y - uBase.y);                  // fade where the smoke meets the sand (instead of depth-fade)
  vec3 c = mix(uSmokeCol, uSmokeCol*1.5, uSteam);   // steam is lit only by sky light and a little leftover fire, no self-emission
  c += uGlowCol*0.25*exp(-max(vW.y - uBase.y, 0.)*1.2);  // smoke base tinted by firelight
  { float fd = length(cameraPosition - vW)*uFogDen; c = mix(c, uFogCol, 1. - exp(-fd*fd)); }
  gl_FragColor = vec4(c, clamp(a, 0., 1.)*(1. - uClay));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const smoke = new THREE.Mesh(particles(NS, 202), smokeMat);
  smoke.frustumCulled = false; smoke.renderOrder = 3; root.add(smoke);

  // --- embers (small bright points, additive)
  const NE = 70;
  const eg = new THREE.BufferGeometry();
  const er = mulberry32(303), es = new Float32Array(NE * 4);
  for (let i = 0; i < es.length; i++) es[i] = er();
  eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NE * 3), 3));
  eg.setAttribute('seed', new THREE.BufferAttribute(es, 4));
  const emberMat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`${COMMON}
attribute vec4 seed; uniform vec3 uBase; uniform vec2 uLean; uniform float uWind, uWindT, uEmbers, uPx, uFlameI;
varying float vA;
void main(){
  float life = fract((0.35 + 0.4*seed.y)*uTime + 0.5*uWindT + seed.x);
  float on = step(seed.w, uEmbers);
  vec3 p = uBase + vec3((seed.z - .5)*0.3, 0.15 + life*(1.4 + 2.4*seed.y), (seed.y - .5)*0.3);
  p.xz += uLean*life*(1.2 + 3.0*seed.z)*(0.6 + uWind)*(0.5 + seed.w);
  p.y += sin(uTime*1.7 + seed.y*30.)*0.25*life;
  p.x += sin(uTime*3.1 + seed.x*50.)*0.18*life; p.z += cos(uTime*2.7 + seed.z*40.)*0.18*life;
  vA = on*(1. - life)*(0.6 + 0.4*sin(uTime*13. + seed.x*90.));
  gl_PointSize = uPx*(1.6 + 1.2*seed.z);
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
  if (on < 0.5) gl_Position = vec4(2., 2., 2., 1.);
}`,
    fragmentShader: /* glsl */`uniform float uFlameI; varying float vA;
void main(){ vec2 d = gl_PointCoord - .5; float a = (1. - smoothstep(0.1, 0.5, length(d)))*vA;
  gl_FragColor = vec4(vec3(1.0, 0.45, 0.10)*a*max(uFlameI, 1.)*1.2, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const embers = new THREE.Points(eg, emberMat); embers.frustumCulled = false; embers.renderOrder = 5; root.add(embers);

  G.scene.add(root);
  const fireK = kelvinToRGB(2300);
  const light = G.lights.fireLight;
  light.color.setRGB(...fireK);
  const W = new THREE.Vector2(WIND_DIR[0], WIND_DIR[1]);
  G.fire = { base, PU };

  return {
    reflect: [structure],
    update(t, dt, P, D) {
      const expo = G.expo;
      const wind = P.wind, steam = P.steam || 0;
      const flame = Math.min(1.2, P.flame);
      // flicker: low-frequency noise 2–8 Hz; wind makes it faster and stronger
      const ft = t + 1.2 * P.windT;   // flicker time = ∫(1 + 1,2·W)dτ: wind speeds it up without phase jumps
      const flick = 1 + (0.16 + 0.12 * wind) * ((vn(ft * 2.3) - 0.5) * 1.4 + (vn(ft * 5.1 + 7) - 0.5) * 0.8 + (vn(ft * 7.7 + 3) - 0.5) * 0.4);
      PU.uFlame.value = flame * (0.92 + 0.16 * (vn(t * 1.3) - 0.5));
      PU.uFlick.value = 1 + 0.7 * wind;
      PU.uLean.value.copy(W).multiplyScalar(wind * (0.9 + 0.5 * vn(t * 0.7)) * 1.1);
      // flame brightness (pre-exposed, soft clamp: by day the fire is faint, not glowing)
      PU.uFlameI.value = Math.min(5000 * expo, 2.2) * flick;
      // smoke: from the table; after rain puts the fire out only a thin wisp remains, then it goes out
      PU.uSmoke.value = P.smoke * (1 - 0.3 * wind) + (P.wisp || 0) * 0.3;
      PU.uSteam.value = steam;
      PU.uEmbers.value = Math.min(1, flame * (0.35 + 0.6 * wind) + P.ember * 0.12);   // rain/storm: no embers
      PU.uPx.value = G.renderer.getPixelRatio() * (G.renderer.domElement.height / 1080 > 0.6 ? 1.3 : 1);
      // smoke takes sky light + sun
      const amb = (G.skyE + G.sunE * 0.6 + G.moonE * 0.5) / Math.PI;
      PU.uSmokeCol.value.setRGB(0.62 * amb, 0.62 * amb, 0.65 * amb);
      // point light (candela, pre-exposed)
      // small campfire: ~7,5 cd when burning steadily (≈ 95 lm), embers ~0,8 cd; 1/d² + soft cutoff at 7 m (Three: distance)
      const cd = (7.5 * flame + 0.8 * P.ember) * flick;
      U.uEmber.value = 1;
      light.intensity = cd * expo;
      light.position.set(base.x + PU.uLean.value.x * 0.25, base.y + 0.5, base.z + PU.uLean.value.y * 0.25);
      U.uFirePos.value.copy(light.position).setY(base.y);
      U.uFireCol.value.setRGB(fireK[0] * cd * expo, fireK[1] * cd * expo, fireK[2] * cd * expo);
      U.uFirePos.value.y = base.y;
      // embers: luminance soft-clamped by exposure
      const emb = Math.min(900 * expo, 3.0) * Math.max(P.ember, flame * 0.8) * (0.85 + 0.3 * vn(t * 1.1));
      U.uEmberCol.value.setRGB(1.0 * emb, 0.28 * emb, 0.06 * emb);
      PU.uGlowCol.value.setRGB(fireK[0], fireK[1] * 0.85, fireK[2] * 0.7).multiplyScalar(Math.min(60 * expo, 0.35) * (flame * flick + 0.25 * P.ember));
      G.fireState = { flame, flick, smoke: PU.uSmoke.value, steam, embers: PU.uEmbers.value, cd };
    },
  };
}
