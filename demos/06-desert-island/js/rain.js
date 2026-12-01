// Rain and lightning. GPU rain streaks: each drop is a quad stretched along its velocity (fall + wind) inside a cone volume in front of the fixed
// camera, position is a function of t (wrapped in the volume), minimum width ~1 px to avoid sparkle. Streak count by quality
// level × rain intensity (drawRange), ≤ 10k. Lightning bolt: branching zigzag strip, rebuilt from the event seed (events.js),
// lit by the envelope of the flash strokes; the global flash is applied by main.js to the sky, clouds and sky light.
import * as THREE from 'three';
import { CAM, WIND_DIR } from './config.js';
import { mulberry32 } from './procgen-core.js';

export function build(G) {
  const U = G.uniforms;
  const MAX = G.QQ.rain;
  const rnd = mulberry32(555);
  const seed = new Float32Array(MAX * 4 * 4), corner = new Float32Array(MAX * 4 * 2), idx = new Uint32Array(MAX * 6);
  for (let i = 0; i < MAX; i++) {
    const s = [rnd(), rnd(), Math.pow(rnd(), 1.6), rnd()]; // z: depth, denser near the camera
    for (let k = 0; k < 4; k++) { seed.set(s, (i * 4 + k) * 4); corner.set([[0, -1], [0, 1], [1, 1], [1, -1]][k], (i * 4 + k) * 2); }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const fwd = new THREE.Vector3(CAM.target[0] - CAM.pos[0], 0, CAM.target[2] - CAM.pos[2]).normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const RU = {
    uFwd: { value: fwd }, uRight: { value: right }, uCam: { value: new THREE.Vector3(...CAM.pos) },
    uRainAmt: { value: 0 }, uRainCol: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uVel: { value: new THREE.Vector3() }, uSx: { value: 0 }, uFall: { value: 0 },
  };
  const uni = Object.assign({}, U, RU);
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
uniform float uTime, uSx, uFall; uniform vec3 uFwd, uRight, uCam, uVel; uniform vec2 uRes; uniform float uRainAmt;
attribute vec4 seed; attribute vec2 corner;
varying float vA; varying float vX;
void main(){
  float depth = 1.5 + seed.z*55.;
  float halfW = depth*0.62 + 1.5;
  float H = 2.0 + depth*0.35;
  float sx = uSx;      // horizontal drift = ∫velocity dτ (integrated phase)
  float lat = mod((seed.x - .5)*2.*halfW + sx + halfW, 2.*halfW) - halfW;
  float fall = uFall/(H*1.6) + seed.y;
  float y = (1. - fract(fall))*H*1.6 - H*0.45 + uCam.y - 0.6*H;
  vec3 p = uCam + uFwd*depth + uRight*lat + vec3(0., y, 0.);
  vec3 p1 = p - uVel*0.05*(0.8 + 0.4*seed.w);    // streak = fall distance in ~1/22 s
  vec4 c0 = projectionMatrix*viewMatrix*vec4(p, 1.), c1 = projectionMatrix*viewMatrix*vec4(p1, 1.);
  vec2 s0 = c0.xy/c0.w, s1 = c1.xy/c1.w;
  vec2 dir = normalize(s1 - s0 + 1e-6);
  float wpx = max(0.9, 1.3*uRes.y/1080.)*(1. + 2.5*pow(1. - seed.z, 6.));
  vec2 nrm = vec2(-dir.y, dir.x)/uRes*wpx;  // total width ~1,3 px at 1080p (thin, not below ~1 px)
  vec4 c = corner.x < 0.5 ? c0 : c1;
  c.xy += nrm*corner.y*c.w;
  gl_Position = c;
  float on = step(seed.x*0.999 + seed.w*0.001, 1.0)*step(fract(seed.y*7.31 + seed.x*3.7), uRainAmt);
  vA = on*(0.35 + 0.65*(1. - seed.z))/(1. + 2.5*pow(1. - seed.z, 6.))*(1. - smoothstep(35., 56., depth));
  if (on < 0.5) gl_Position = vec4(2., 2., 2., 1.);
}`,
    fragmentShader: /* glsl */`
uniform vec3 uRainCol; varying float vA;
void main(){ gl_FragColor = vec4(uRainCol, vA*0.32);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const rain = new THREE.Mesh(geo, mat);
  rain.frustumCulled = false; rain.renderOrder = 8; rain.name = 'rain';
  G.scene.add(rain);

  // --- lightning bolt
  const boltMat = new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'attribute float aE; varying float vE; void main(){ vE = aE; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uI; varying float vE; void main(){ float k = 1. - abs(vE); gl_FragColor = vec4(vec3(0.85, 0.88, 1.0)*uI*(pow(k, 10.)*3.2 + k*k*0.3), 1.); // thin core + halo
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const bolt = new THREE.Mesh(new THREE.BufferGeometry(), boltMat);
  bolt.frustumCulled = false; bolt.renderOrder = 7; bolt.visible = false;
  G.scene.add(bolt);
  let boltK = null;
  const camPos = new THREE.Vector3(...CAM.pos);
  function buildBolt(ev) {
    const r = mulberry32(ev.seed);
    const a = G.viewYaw + ev.az * Math.PI / 180;
    const base = new THREE.Vector3(camPos.x + Math.sin(a) * ev.dist, 0, camPos.z - Math.cos(a) * ev.dist);
    const top = base.clone().add(new THREE.Vector3((r() - 0.5) * 300, 1100, (r() - 0.5) * 300));
    const P = [], E = [], I = [];
    const toCam = camPos.clone().sub(base).normalize();
    const strand = (from, to, width, segs, depth) => {
      let p = from.clone(); const pts = [p.clone()];
      for (let i = 1; i <= segs; i++) {
        const t = i / segs; const q = from.clone().lerp(to, t);
        const amp = (r() < 0.25 ? 260 : 110) * (1 - t * 0.5); q.x += (r() - 0.5) * amp; q.z += (r() - 0.5) * amp; q.y += (r() - 0.5) * 40;
        if (i === segs) q.copy(to);
        pts.push(q);
        if (depth < 2 && r() < 0.18) { const bEnd = q.clone().add(new THREE.Vector3((r() - 0.5) * 400, -150 - r() * 300, (r() - 0.5) * 400)); strand(q, bEnd, width * 0.45, 6, depth + 1); }
      }
      for (let i = 0; i < pts.length; i++) {
        const tg = i < pts.length - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1]);
        const side = new THREE.Vector3().crossVectors(tg, toCam).normalize().multiplyScalar(width);
        const o = P.length / 3;
        P.push(...pts[i].clone().add(side).toArray(), ...pts[i].clone().sub(side).toArray()); E.push(1, -1);
        if (i > 0) I.push(o - 2, o - 1, o, o - 1, o + 1, o);
      }
    };
    strand(top, base, 16 * ev.dist / 2500, 34, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(E, 1)); g.setIndex(I);
    bolt.geometry.dispose(); bolt.geometry = g;
  }

  const vel = new THREE.Vector3();
  return {
    update(t, dt, P) {
      const amt = P.rain;
      const n = Math.round(MAX * Math.pow(Math.min(1, amt), 1.8));   // rain thickens more slowly than the clouds: no rain streaks under a still-blue sky
      rain.visible = n > 0 && !G.clay;
      geo.setDrawRange(0, n * 6);
      RU.uRainAmt.value = 1.0;
      const w = P.wind;
      vel.set(WIND_DIR[0] * (1.5 + 9 * w), -(8.5 + 1.5 * w), WIND_DIR[1] * (1.5 + 9 * w));
      RU.uVel.value.copy(vel);
      const wr = WIND_DIR[0] * right.x + WIND_DIR[1] * right.z;
      RU.uSx.value = wr * (1.5 * t + 9 * P.windT); RU.uFall.value = 8.5 * t + 1.5 * P.windT;
      const sz = G.renderer.getDrawingBufferSize(new THREE.Vector2()); RU.uRes.value.copy(sz);
      // rain streaks lit by sky light (and flashes)
      // drops slightly brighter than the sky behind them (sky light scattered through the drops), plus flashes
      const f = U.uFogCol.value, L = 1.7, fl = G.lightning.flash * 1.5;
      RU.uRainCol.value.setRGB(f.r * L + fl, f.g * L + fl, f.b * L + fl);
      const ev = G.lightning.ev;
      if (ev && ev.cg && G.lightning.env > 0.02) {
        if (boltK !== ev.k) { buildBolt(ev); boltK = ev.k; }
        bolt.visible = true;
        boltMat.uniforms.uI.value = G.lightning.env * 6 * ev.strength;
      } else bolt.visible = false;
    },
  };
}
