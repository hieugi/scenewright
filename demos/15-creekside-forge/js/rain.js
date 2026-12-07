// Creekside Forge: rain (B2 Water). One instanced draw, every streak a pure function of time (stateless, scrubbable):
//  kind 0  falling rain streaks in a world-fixed box that travels with the camera (wrapped, faded at the box edge),
//          count ctx.quality.rainCount; a streak exists when its hash < env.rain, so rain thins instead of popping;
//          none under the shed roof;
//  kind 1  drips from the front eave line of the shed: a bead grows, lets go, falls under gravity;
//  kind 2  the splash crown where each drip lands (4 droplets, ballistic);
//  kind 3  splashes of rain on the ground in front of the shed and the trough (random spots, 4 droplets).
// Streaks keep a fixed screen width (sub-pixel ones fade instead of thickening) and catch warm light near the forge.
// Rings on the water are in the water shaders (water.js / trough.js), at the same rain density.
import { estimateSkyRadiance } from './water/common.js';

const MAX_LIGHTS = 2;
const VERT = /* glsl */ `
attribute vec2 aCorner;            // x side -1/+1, y 0 head (lower end) / 1 tail
attribute vec4 iA, iB, iC;
uniform float uTime, uRain, uDrip, uDpr;
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec2 uFwd, uWind;
uniform vec4 uRoof;                // x0, x1, z0, z1 of the roof footprint
uniform vec2 uRoofY;               // roof height at z0 (back) and z1 (front)
uniform vec4 uOpen;                // shed open front: x0, x1, z of the front plane, top y
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec3 uLightCol[${MAX_LIGHTS}];
varying float vSide, vAlpha, vEnd, vW;
varying vec3 vLit;
#include <fog_pars_vertex>
float rh(vec2 c) {
  uvec2 q = uvec2(ivec2(floor(c)));
  uint h = q.x * 374761393u + q.y * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u;
  return float(h >> 8u) / 16777216.0;
}
const float G = 9.81;
bool underRoof(vec3 p) {
  if (p.x < uRoof.x - 0.05 || p.x > uRoof.y + 0.05 || p.z < uRoof.z - 0.05 || p.z > uRoof.w + 0.05) return false;
  float ry = mix(uRoofY.x, uRoofY.y, clamp((p.z - uRoof.z) / (uRoof.w - uRoof.z), 0.0, 1.0));
  return p.y < ry + 0.08;
}
void kill() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vSide = 0.0; vAlpha = 0.0; vEnd = 0.0; vW = 1.0; vLit = vec3(0.0); }
void main() {
  float kind = iB.y;
  vec3 head, tail; float alpha, wpx = 1.0;
  if (kind < 0.5) {                                   // rain streak
    vec3 B = vec3(16.0, 11.0, 16.0);
    vec3 center = uCam + vec3(uFwd.x * 5.5, 1.0, uFwd.y * 5.5);
    float sp = 6.0 * (0.85 + 0.3 * iA.w);
    vec3 vel = vec3(uWind.x, -sp, uWind.y);
    vec3 rel = mod(iA.xyz * B + vel * uTime - center + 0.5 * B, B) - 0.5 * B;
    head = center + rel;
    tail = head - vel * 0.026;
    alpha = 0.2 * smoothstep(0.0, 0.08, uRain - iB.x);      // light rain: faint streaks
    float e = max(abs(rel.x) / (0.5 * B.x), abs(rel.z) / (0.5 * B.z));
    alpha *= (1.0 - smoothstep(0.7, 1.0, e)) * (1.0 - smoothstep(0.75, 1.0, abs(rel.y) / (0.5 * B.y)));
    // no rain under the roof: a streak dies if either end is inside the roof footprint (plus 5 cm) below the roof
    if (underRoof(head) || underRoof(tail)) alpha = 0.0;
  } else if (kind < 1.5) {                            // eave drip: iA = eave point (xyz) + ground y; iC.x grow time
    float h = iA.y - iA.w, tf = sqrt(2.0 * h / G), grow = iC.x, cyc = grow + tf;
    float c = mod(uTime + iC.y * cyc, cyc);
    if (c < grow) {
      float s = c / grow;
      head = iA.xyz - vec3(0.0, 0.003 + 0.007 * s, 0.0); tail = iA.xyz; wpx = 0.8 + 1.2 * s;
      alpha = 0.55 * s;
    } else {
      float a = c - grow, v = G * a;
      head = iA.xyz - vec3(0.0, 0.5 * G * a * a, 0.0);
      tail = head + vec3(0.0, 0.012 + v * 0.03, 0.0);
      alpha = 0.6;
    }
    alpha *= smoothstep(0.0, 0.08, uDrip - iB.x);
  } else {                                            // splash droplet (2: under a drip, 3: rain on the ground)
    float cyc, c, slot = iC.w;
    vec3 base = iA.xyz;
    float gate;
    if (kind < 2.5) {
      float h = iC.z, tf = sqrt(2.0 * h / G), grow = iC.x; cyc = grow + tf;
      c = mod(uTime + iC.y * cyc, cyc);            // age since the drip landed (its cycle wraps at impact)
      gate = smoothstep(0.0, 0.08, uDrip - iB.x);
    } else {
      cyc = iC.x;
      float n = floor(uTime / cyc + iC.y);
      c = (fract(uTime / cyc + iC.y)) * cyc;
      base.xz += (vec2(rh(vec2(n, slot)), rh(vec2(slot, n + 7.0))) - 0.5) * 0.9;
      gate = step(rh(vec2(n * 3.0 + 1.0, slot)), uRain * 0.95);
    }
    float life = 0.2;
    if (c > life) { kill(); return; }
    float ph = iA.w, sp = kind > 2.5 ? 0.75 : 1.0;
    vec3 v0 = vec3(cos(ph) * 0.45, 1.05, sin(ph) * 0.45) * (0.7 + 0.6 * fract(ph * 7.31)) * sp;
    head = base + vec3(cos(ph), 0.0, sin(ph)) * 0.01 + v0 * c - vec3(0.0, 0.5 * G * c * c, 0.0);
    vec3 vel = v0 - vec3(0.0, G * c, 0.0);
    tail = head - vel * 0.018;
    if (head.y < base.y - 0.002) { kill(); return; }
    alpha = 0.55 * gate * (1.0 - c / life); wpx = 0.9;
  }
  if (alpha <= 0.002) { kill(); return; }
  vec4 a = projectionMatrix * viewMatrix * vec4(head, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(tail, 1.0);
  if (a.w < 0.15 || b.w < 0.15) { kill(); return; }
  // width by depth: near drops are wide, soft and faint; far ones hairlines fading into the haze
  float dn = clamp((a.w - 1.0) / 4.0, 0.0, 1.0), df = smoothstep(7.0, 20.0, a.w);
  float wcss = mix(mix(2.4, 1.0, dn), 0.6, df) * wpx;
  vW = wcss * uDpr;
  alpha *= mix(mix(0.5, 1.0, dn), 0.55, df);
  // camera-facing quad in world space, its width a fixed number of pixels at the drop's depth
  float pxW = a.w * 2.0 / (projectionMatrix[1][1] * uRes.y);          // metres per pixel at this depth
  float hw = max(vW, 1.0) * 0.5 + 1.0;                                  // half width (px), +1 px for the soft edge
  vec3 ax = tail - head; float lenW = length(ax);
  vec3 axn = lenW > 1e-5 ? ax / lenW : vec3(0.0, 1.0, 0.0);
  vec3 side = cross(axn, normalize(uCam - head));
  side = length(side) > 1e-4 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  bool isHead = aCorner.y < 0.5;
  vec3 corner = (isHead ? head - axn * 0.5 * pxW : tail + axn * 0.5 * pxW) + side * aCorner.x * hw * pxW;
  gl_Position = projectionMatrix * viewMatrix * vec4(corner, 1.0);
  vSide = aCorner.x * hw; vEnd = aCorner.y;
  vec2 sa = a.xy / a.w, sb = b.xy / b.w;
  float len = length((sb - sa) * uRes * 0.5);                           // streak length on screen (px)
  vAlpha = alpha * clamp(len / 3.0, 0.3, 1.0) * min(vW, 1.0);
  // light caught from the forge (inverse square, forward-scattering drop). The forge is inside the shed: only drops in
  // the light that leaves through the open front catch it (a wedge widening away from the opening), not those beside
  // or behind the walls (round 2 lit every drop around the shed, warm streaks over the dark wall)
  vec3 lit = vec3(0.0);
  float out_ = head.z - uOpen.z;
  float cx = 0.5 * (uOpen.x + uOpen.y), hwO = 0.5 * (uOpen.y - uOpen.x) + 0.8 * max(out_, 0.0);
  float spill = smoothstep(-0.05, 0.25, out_) * (1.0 - smoothstep(hwO - 0.4, hwO + 0.2, abs(head.x - cx)))
              * (1.0 - smoothstep(uOpen.w + 0.3 * max(out_, 0.0) - 0.3, uOpen.w + 0.3 * max(out_, 0.0) + 0.2, head.y));
  if (spill > 0.0) for (int k = 0; k < ${MAX_LIGHTS}; k++) {
    if (uLightPos[k].w <= 0.0) continue;
    vec3 d = uLightPos[k].xyz - head;
    lit += uLightCol[k] * (0.03 / (dot(d, d) + 0.25));
  }
  vLit = lit * spill;
  vec4 mvPosition = viewMatrix * vec4(head, 1.0);
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
uniform vec3 uSky;
uniform float uGray;
varying float vSide, vAlpha, vEnd, vW;
varying vec3 vLit;
#include <fog_pars_fragment>
void main() {
  float wd = max(vW, 1.0);
  float edge = vW > 2.2 ? exp(-vSide * vSide / (0.18 * wd * wd)) : clamp(wd * 0.5 + 0.5 - abs(vSide), 0.0, 1.0);
  float a = min(vAlpha * edge * mix(1.0, 0.35, vEnd), 0.9);
  if (a < 0.003) discard;
  vec3 c = uSky * 1.25 + vLit;
  gl_FragColor = vec4(c, a);
  #include <fog_fragment>
  if (uGray > 0.5) gl_FragColor.rgb = vec3(dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function create(ctx) {
  const { THREE, layout } = ctx;
  const S = layout.shed, T = layout.terrain, R = ctx.rng('rain');
  const nRain = Math.max(0, Math.round(ctx.quality.rainCount ?? 1500));
  // eave line (front, +z): assumed at z = d/2 + overhang, x over the width plus overhang, y = eaveY (B3 builds the roof)
  // round 2, from B3 (shed.js roofPlanes): roof x ±2.40 about the shed centre, z −1.95…2.20; drip edge z 2.20, y 2.30;
  // underside y = 2.30 + (2.20 − z)·0.144578 (2.90 at the back)
  const ROOF = { x0: S.x - 2.40, x1: S.x + 2.40, z0: S.z - 1.95, z1: S.z + 2.20, yFront: 2.30, slope: 0.144578 };
  const eaveZ = ROOF.z1, eaveX0 = ROOF.x0 + 0.08, eaveX1 = ROOF.x1 - 0.08;
  const NDRIP = 24, NSPLASH_DROP = 4, NGROUND = 60;
  const total = nRain + NDRIP + NDRIP * NSPLASH_DROP + NGROUND * NSPLASH_DROP;
  const iA = new Float32Array(total * 4), iB = new Float32Array(total * 4), iC = new Float32Array(total * 4);
  let k = 0;
  for (let i = 0; i < nRain; i++, k++) {
    iA.set([R(), R(), R(), R()], k * 4); iB.set([R(), 0, 0, 0], k * 4);
  }
  const drips = [];
  for (let i = 0; i < NDRIP; i++) {
    const x = eaveX0 + ((i + 0.2 + 0.6 * R()) / NDRIP) * (eaveX1 - eaveX0);
    const gy = T.height(x, eaveZ);
    const grow = 0.35 + 1.1 * R(), phase = R(), gate = R() * 0.9;
    drips.push({ x, gy, grow, phase });
    iA.set([x, ROOF.yFront - 0.01, eaveZ, gy], k * 4); iB.set([gate, 1, 0, 0], k * 4); iC.set([grow, phase, 0, i], k * 4); k++;
    for (let j = 0; j < NSPLASH_DROP; j++, k++) {
      iA.set([x, gy, eaveZ, (j / NSPLASH_DROP) * Math.PI * 2 + R() * 1.2], k * 4);
      iB.set([gate, 2, 0, 0], k * 4); iC.set([grow, phase, ROOF.yFront - 0.01 - gy, i], k * 4);
    }
  }
  // ground splash spots: the pad in front of the shed and around the trough (where the camera looks), not on water
  const spots = [];
  for (let tries = 0; spots.length < NGROUND && tries < 2000; tries++) {
    const x = -3.2 + R() * 8.4, z = eaveZ + 0.15 + R() * 3.6;
    const n = layout.creek.nearest(x, z);
    if (n.edge > -0.2 && n.edge < 0.35) continue;             // keep off the water and its edge
    if (n.edge < 0) continue;
    spots.push([x, T.height(x, z), z]);
  }
  for (let s = 0; s < spots.length; s++) {
    const [x, y, z] = spots[s], cyc = 0.45 + 0.6 * R(), off = R();
    for (let j = 0; j < NSPLASH_DROP; j++, k++) {
      iA.set([x, y + 0.002, z, (j / NSPLASH_DROP) * Math.PI * 2 + R() * 1.5], k * 4);
      iB.set([0, 3, 0, 0], k * 4); iC.set([cyc, off, 0, s + 100], k * 4);
    }
  }
  const count = k;

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));     // unused, required by three
  geo.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]), 2));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(iA, 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(iB, 4));
  geo.setAttribute('iC', new THREE.InstancedBufferAttribute(iC, 4));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uRain: { value: ctx.env.rain }, uDrip: { value: ctx.env.rain }, uDpr: { value: 1 },
    uRes: { value: new THREE.Vector2(1920, 1080) }, uCam: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector2(0, -1) },
    uWind: { value: new THREE.Vector2(0.35, 0.12) },
    uRoof: { value: new THREE.Vector4(ROOF.x0, ROOF.x1, ROOF.z0, ROOF.z1) },
    uRoofY: { value: new THREE.Vector2(ROOF.yFront + (ROOF.z1 - ROOF.z0) * ROOF.slope, ROOF.yFront) },
    uOpen: { value: new THREE.Vector4(S.x + (S.inner?.x0 ?? -2.2), S.x + (S.inner?.x1 ?? 2.2), S.z + S.d / 2, S.eaveY ?? 2.3) },
    uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
    uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
    uSky: { value: new THREE.Vector3(0.05, 0.06, 0.075) }, uGray: { value: ctx.diag === 'gray' ? 1 : 0 },
  }]);
  const mat = new THREE.ShaderMaterial({ name: 'rainStreaks', vertexShader: VERT, fragmentShader: FRAG, uniforms, fog: true,
    transparent: true, depthWrite: false });
  mat.userData.keepInClay = true;
  ctx.materials.register('rainStreaks', mat, ['water', 'fx']);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'rain'; mesh.frustumCulled = false; mesh.renderOrder = 5;
  mesh.userData.noWarmup = false;
  ctx.scene.add(mesh);
  ctx.modules.water?.hideDuring?.push(mesh);           // not in the creek's mirror pass

  const v2 = new THREE.Vector2(), fwd = new THREE.Vector3(), sky = new THREE.Vector3();
  let wet = ctx.env.rain, lightTimer = 0, skyTimer = 0;
  // warm-up runs every rain state with dt = 0: start from the real state, not from the last warm-up combination
  ctx.registerWarmup((c) => { wet = c.rain; uniforms.uRain.value = c.rain; uniforms.uDrip.value = c.rain; });
  const lights = [];
  function pickLights() {
    lights.length = 0;
    ctx.scene.traverse((o) => { if ((o.isPointLight || o.isSpotLight) && /forge/i.test(o.name)) lights.push(o); });
    lights.sort((a, b) => b.intensity - a.intensity);
  }
  const tmp = new THREE.Vector3();
  const api = {
    update(dt, t) {
      uniforms.uTime.value = t;
      const rain = ctx.env.rain;
      uniforms.uRain.value = rain;
      // eaves keep dripping a few seconds after the rain stops (water running off the roof), then stop completely
      wet = rain > wet ? rain : wet + (rain - wet) * (1 - Math.exp(-dt / 4));
      if (rain < 0.003 && wet < 0.02) wet = 0;
      uniforms.uDrip.value = wet;
      mesh.visible = wet > 0.003 || rain > 0.003;
      ctx.renderer.getDrawingBufferSize(v2);
      uniforms.uRes.value.copy(v2);
      uniforms.uDpr.value = ctx.renderer.getPixelRatio();
      const cam = ctx.camera;
      uniforms.uCam.value.setFromMatrixPosition(cam.matrixWorld);
      cam.getWorldDirection(fwd); const l = Math.hypot(fwd.x, fwd.z) || 1;
      uniforms.uFwd.value.set(fwd.x / l, fwd.z / l);
      uniforms.uWind.value.set(0.35 + 0.15 * Math.sin(t * 0.23), 0.12 + 0.08 * Math.sin(t * 0.17 + 1));
      // frame-based (dt is 0 in frozen captures): lights re-picked every 60 frames, sky every frame
      lightTimer -= 1; skyTimer = 0;
      if (lightTimer <= 0) { pickLights(); lightTimer = 60; }
      for (let i = 0; i < MAX_LIGHTS; i++) {
        const o = lights[i];
        if (o && o.visible && o.intensity > 0) { o.getWorldPosition(tmp); uniforms.uLightPos.value[i].set(tmp.x, tmp.y, tmp.z, 1); uniforms.uLightCol.value[i].set(o.color.r, o.color.g, o.color.b).multiplyScalar(o.intensity); }
        else uniforms.uLightPos.value[i].w = 0;
      }
      if (skyTimer <= 0) { estimateSkyRadiance(ctx, sky); uniforms.uSky.value.copy(sky); skyTimer = 0.5; }
    },
    check() {
      // CPU replica of the gates: drips / drip splashes alive (smoothstep(0, .08, uDrip - gate) > 0), streaks alive
      // (uRain - gate > 0), counted only when it is not raining
      const dry = ctx.env.rain < 0.003 && ctx.env.target.rain < 0.003;
      let dripsDry = 0;
      if (dry) {
        for (let i = 0; i < count; i++) {
          const kind = iB[i * 4 + 1], gate = iB[i * 4];
          if (kind > 0.5 && kind < 2.5 && wet - gate > 0) dripsDry++;
          else if (kind < 0.5 && ctx.env.rain - gate > 0) dripsDry++;
          else if (kind > 2.5 && ctx.env.rain > 0) dripsDry++;
        }
        if (!mesh.visible) dripsDry = 0;
      }
      const rr = rainUnderRoof(ctx.time.t);
      return { invariants: [
        { name: 'dripsWhenDry', ok: dripsDry === 0, value: dry ? dripsDry : 'raining' },
        { name: 'rainUnderRoof', ok: rr === 0, value: rr },
      ], info: { streaks: nRain, drips: NDRIP, splashSpots: spots.length, instances: count, wet: +wet.toFixed(3), lights: lights.length, eave: { z: eaveZ, x0: eaveX0, x1: eaveX1, y: ROOF.yFront }, roof: ROOF } };
    },
    dispose() { ctx.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
  // CPU replica of the streak positions (same formula as the vertex shader) at time t: streaks with alpha > 0 whose
  // head or tail lies under the roof (footprint from B3: x ±2.7, z −2.05…2.2, eave y 2.3 front / 2.9 back)
  function rainUnderRoof(t) {
    const B = [16, 11, 16], c = uniforms.uCam.value, f = uniforms.uFwd.value, w = uniforms.uWind.value, rain = uniforms.uRain.value;
    const ctr = [c.x + f.x * 5.5, c.y + 1, c.z + f.y * 5.5];
    const ro = uniforms.uRoof.value, ry = uniforms.uRoofY.value;
    const inside = (x, y, z) => x > ro.x && x < ro.y && z > ro.z && z < ro.w && y < ry.x + (ry.y - ry.x) * Math.min(1, Math.max(0, (z - ro.z) / (ro.w - ro.z)));
    const under = (x, y, z) => x >= ro.x - 0.05 && x <= ro.y + 0.05 && z >= ro.z - 0.05 && z <= ro.w + 0.05 && y < ry.x + (ry.y - ry.x) * Math.min(1, Math.max(0, (z - ro.z) / (ro.w - ro.z))) + 0.08;
    let bad = 0;
    for (let i = 0; i < nRain; i++) {
      if (rain - iB[i * 4] <= 0) continue;
      const sp = 6 * (0.85 + 0.3 * iA[i * 4 + 3]), vel = [w.x, -sp, w.y], head = [0, 0, 0], tail = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const v = iA[i * 4 + a] * B[a] + vel[a] * t - ctr[a] + 0.5 * B[a];
        head[a] = ctr[a] + (v - B[a] * Math.floor(v / B[a])) - 0.5 * B[a];
        tail[a] = head[a] - vel[a] * 0.026;
      }
      if (under(...head) || under(...tail)) continue;            // killed in the shader
      for (let q = 0; q <= 4; q++) {                              // any point of the drawn segment under the roof?
        const k = q / 4, x = head[0] + (tail[0] - head[0]) * k, y = head[1] + (tail[1] - head[1]) * k, z = head[2] + (tail[2] - head[2]) * k;
        if (inside(x, y, z)) { bad++; break; }
      }
    }
    return bad;
  }
  return {
    mesh, check: api.check, update: api.update, dispose: api.dispose,
  };
}
