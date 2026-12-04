// beams.js — light from the lit openings on the wet street (round 7: pavement streaks only).
// Round 7 (user note): the window/door light-shaft volumes and the opening-glow planes are gone. Seen from the quay they
// projected over the shop's own window and wall as a soft diagonal band with no readable source. A shaft is only drawn
// where haze is lit by a visible source and it must never cross a wall or window; from every camera here a shaft leaving
// a facade toward the viewer lies over that facade, so none is drawn. The lit interior seen through the glass already
// says the window is lit; the rain streaks near lights still catch warm light in rain.js (uWarm).

// Round 5: the reflections of the lit openings on the wet pavement. Analytic planar mirror: the camera mirrored in the
// pavement plane looks through each pavement pixel at the facade plane; where that ray lands inside a lit opening the
// pixel shows it. A wet rough surface stretches the image toward the viewer (the landing point may climb well above
// the opening's top with a soft tail) and breaks it into streaks along the view (noise long in z, short in x), so each
// shop throws a warm vertical streak toward the camera instead of the broad sheen. One additive quad, one draw call.
const PAVE_N = 12;
const PAVE_VERT = /* glsl */`
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const PAVE_FRAG = /* glsl */`
uniform vec3 uCam, uColor;
uniform vec4 uOpA[${PAVE_N}];   // x centre, half width, y bottom, y top
uniform vec4 uOpB[${PAVE_N}];   // facade z, strength, -, -
uniform float uGround, uTime, uRain, uStrength, uFlash;
varying vec3 vWorld;
#include <fog_pars_fragment>
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  vec3 Cm = vec3(uCam.x, 2.0 * uGround - uCam.y, uCam.z);       // camera mirrored in the pavement
  vec3 d = vWorld - Cm;
  float acc = 0.0;
  for (int i = 0; i < ${PAVE_N}; i++) {
    vec4 A = uOpA[i]; vec4 B = uOpB[i];
    if (B.y <= 0.0 || vWorld.z <= B.x || d.z >= -1e-3) continue;
    float t = (B.x - Cm.z) / d.z;
    vec3 Q = Cm + d * t;                                         // where the mirrored ray meets the facade plane
    float h = A.w - A.z;
    float ax = exp(-pow(abs(Q.x - A.x) / A.y, 2.0) * 1.6);       // soft core across the opening
    float ay = smoothstep(A.z - 0.25, A.z + 0.2, Q.y) * exp(-max(Q.y - A.w, 0.0) / (0.9 * h + 0.6));
    acc += B.y * ax * ay;
  }
  if (acc < 1e-3) discard;
  // breakup: long along the view (z), short across (x), drifting with the rain on the stones
  // (seen at grazing angles z is foreshortened ~5x, so the cells are ~10x longer in z than in x to read as streaks)
  float n = vnoise(vec3(vWorld.x * 7.0, vWorld.z * 0.55, uTime * 0.6)) * 0.6 + vnoise(vec3(vWorld.x * 19.0, vWorld.z * 1.4, uTime * 1.1)) * 0.4;
  float brk = 0.2 + 1.4 * smoothstep(0.3, 0.8, n);
  float V = normalize(uCam - vWorld).y;
  float fres = 0.25 + 0.75 * pow(1.0 - clamp(V, 0.0, 1.0), 3.0);  // grazing view: the wet stone mirrors more
  float wet = 0.45 + 0.55 * uRain;
  vec3 c = uColor * min(acc, 1.4) * brk * fres * wet * uStrength * (1.0 - 0.6 * uFlash);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export async function create(ctx) {
  const { THREE, scene, camera } = ctx;
  const L = ctx.layout || {};
  const shop = L.lanternShop || {};
  const groundY = Number.isFinite(L.quayTop) ? L.quayTop : 0;
  // shafts kept: none (see the header). Each kept shaft would be { sourced, crossesFacade }.
  const beams = [];

  // ---------------------------------------------------------------- pavement streaks (round 5)
  const ops = [];
  const shopZ = shop.front && shop.front.max ? shop.front.max.z : -3.95;
  const addOp = (x0, x1, y0, y1, z, k) => { if (ops.length < PAVE_N && Number.isFinite(x0 + x1 + y0 + y1 + z)) ops.push([(x0 + x1) / 2, Math.max(0.15, (x1 - x0) / 2), y0, y1, z, k]); };
  if (shop.window && shop.window.isBox3) addOp(shop.window.min.x, shop.window.max.x, shop.window.min.y, shop.window.max.y, shop.window.max.z, 1.0);
  if (shop.door && shop.door.isBox3) addOp(shop.door.min.x, shop.door.max.x, shop.door.min.y, shop.door.max.y, shop.door.max.z, 0.9);
  const sx0 = Number.isFinite(shop.x0) ? shop.x0 : -3, sx1 = Number.isFinite(shop.x1) ? shop.x1 : 2;
  if (Array.isArray(L.lightHints)) for (const h of L.lightHints) {
    if (!h || !h.pos || h.kind !== 'interior' || (h.pos.x > sx0 && h.pos.x < sx1)) continue;
    addOp(h.pos.x - (h.open ? 0.8 : 0.45), h.pos.x + (h.open ? 0.8 : 0.45), 0.2, 2.2, shopZ, h.open ? 0.8 : 0.45);
  }
  if (L.gate && L.gate.center) addOp(L.gate.center.x - 0.8, L.gate.center.x + 0.8, 0.35, 3.0, -5.3, 0.6);
  if (Array.isArray(L.windows)) for (const b of L.windows) if (b && b.isBox3 && b !== shop.window) addOp(b.min.x, b.max.x, b.min.y, b.max.y, b.max.z, 0.35);
  let pave = null;
  if (ops.length) {
    const opA = Array.from({ length: PAVE_N }, () => new THREE.Vector4()), opB = Array.from({ length: PAVE_N }, () => new THREE.Vector4());
    ops.forEach((o, i) => { opA[i].set(o[0], o[1], o[2], o[3]); opB[i].set(o[4], o[5], 0, 0); });
    const xs = ops.map((o) => o[0]);
    const px0 = Math.min(...xs) - 3, px1 = Math.max(...xs) + 3;
    const pz0 = Math.min(...ops.map((o) => o[4])), pz1 = (Number.isFinite(L.quayEdge) ? L.quayEdge : 0) - 0.06;
    const pg = new THREE.PlaneGeometry(px1 - px0, pz1 - pz0); pg.rotateX(-Math.PI / 2);
    const pmat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uCam: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(0xffb55a) }, uGround: { value: groundY },
        uTime: { value: 0 }, uRain: { value: 1 }, uStrength: { value: 0.6 }, uFlash: { value: 0 },
        uOpA: { value: opA }, uOpB: { value: opB },
      }]),
      vertexShader: PAVE_VERT, fragmentShader: PAVE_FRAG, fog: true,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    pmat.uniforms.uOpA.value = opA; pmat.uniforms.uOpB.value = opB;
    const pm = new THREE.Mesh(pg, pmat);
    pm.position.set((px0 + px1) / 2, groundY + 0.012, (pz0 + pz1) / 2);
    pm.name = 'fx.paveStreaks'; pm.userData.fx = true; pm.userData.noReflect = true; pm.renderOrder = 4;
    scene.add(pm);
    pave = { mesh: pm, mat: pmat, g: pg };
  }

  let clock = 0;
  return {
    update(dt) {
      clock += dt * (ctx.reduced ? 0.3 : 1);
      camera.updateMatrixWorld();
      const rain = (ctx.fx && Number.isFinite(ctx.fx.rain)) ? ctx.fx.rain : 1;
      const flash = (ctx.fx && Number.isFinite(ctx.fx.flash)) ? ctx.fx.flash : 0;
      if (pave) {
        const u = pave.mat.uniforms;
        u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
        u.uTime.value = clock; u.uRain.value = rain; u.uFlash.value = Math.min(1, flash);
      }
    },
    check() { return { beams: beams.length, glowPlanes: 0, beamsWithoutSource: beams.filter((b) => !b.sourced).length, beamsCrossingFacade: beams.filter((b) => b.crossesFacade).length, paveStreaks: ops.length }; },
    dispose() { if (pave) { scene.remove(pave.mesh); pave.g.dispose(); pave.mat.dispose(); } },
    onContextRestored() {},
  };
}
