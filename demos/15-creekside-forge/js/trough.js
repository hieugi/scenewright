// Creekside Forge: the stone trough and its wooden flume (B2 Water).
// - Carved stone basin (solid), tooled-stone texture baked at load (matcore.bakeSurface, 256²), darker and greener
//   inside below the waterline.
// - Wooden flume on trestles from layout.trough.spout.from to .outlet; a thin sheet of water runs in it and pours from
//   the lip as a parabolic jet that narrows as it speeds up (continuity), landing in the basin.
// - Clear shallow water: pour ripples (capillary-gravity dispersion) + the same stateless rain rings as the creek,
//   Schlick Fresnel, Beer–Lambert to the floor.
// - Caustics on the floor by splatting refracted light packets (recipe caustic-photon-splat): one packet per cell of a
//   grid on the water, refracted through THE SAME normal function as the visible surface (WATER_GLSL), additively
//   splatted into a half-float map ≤ ctx.quality.causticSize, rebuilt at ≤ 15 Hz while the trough is on screen.
//   Light: the strongest directional light (ctx.modules.lights first, else the scene). If there is none (overcast
//   dusk), the bright zenith of the sky acts as a broad source: straight down, irradiance π·L_sky·0.35, wider kernel
//   (softer caustics, as under a real overcast sky).
import { WATER_GLSL, FOG_FACTOR_GLSL, estimateSkyRadiance, findKeyLight } from './water/common.js';

const SIGMA = [0.297, 0.045, 0.017];
const STONE_REP = 1.8;                        // stone texture tiles per metre (r5: 1.3 → 1.8, finer grain)        // clear water, per metre (physical-values waterClear: 1 m -> 0.743/0.956/0.983)
const lin = (h) => { const c = parseInt(h.slice(1), 16); return [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); };

// ---- trough water surface ---------------------------------------------------------------------------------------
const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const WATER_FRAG = /* glsl */ `
uniform float uTime, uRain, uPour, uDepth, uFloorY, uWaterY, uRep, uCausFlat, uCausScale;
uniform vec2 uPourW, uHalfIn;   // pour point (world xz); inner half extents of the basin (local x, z)
uniform vec3 uSkyRad, uSigma, uIrr, uFloorTint, uWallTint;
uniform mat4 uInv;              // world -> trough local
uniform sampler2D uStoneMap, uCaustic;
varying vec3 vWorld;
#include <fog_pars_fragment>
${WATER_GLSL}
${FOG_FACTOR_GLSL}
vec2 troughSlope(vec2 p, float fpm) { return pourSlope(p, uPourW, uTime, uPour, fpm) + rainSlope(p, uTime, uRain, fpm); }
void main() {
  vec2 p = vWorld.xz;
  float fpm = max(length(dFdx(p)), length(dFdy(p)));
  vec2 g = troughSlope(p, fpm);
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vWorld);
  float cosV = max(dot(N, V), 1e-3), F = fresnelWater(cosV);
  vec3 R = reflect(-V, N);
  // What the surface mirrors: a small basin beside the shed wall, under trees. Low rays hit the stone rim, the dark
  // wall and the trunks (a few % of the sky); only steep rays see the rain-hazed sky through the canopy.
  float skyPart = smoothstep(0.35, 0.9, R.y);
  vec3 refl = mix(uSkyRad * 0.06, uSkyRad * 0.7, skyPart);
  // Round 5: what lies under the water is traced here, through the refracted ray, instead of drawn behind a
  // half-transparent surface. Refraction steepens the ray, so from the trough view (19° down) the floor shows beyond
  // the near wall, as it does in a real full basin; straight rays would only ever see the far wall.
  vec3 lp = (uInv * vec4(vWorld, 1.0)).xyz;
  vec3 Tw = refract(-V, N, 1.0 / 1.333);
  vec3 Td = normalize(mat3(uInv) * Tw);
  float tF = (uFloorY - lp.y) / min(Td.y, -1e-3);
  float tX = (sign(Td.x) * uHalfIn.x - lp.x) / (abs(Td.x) > 1e-4 ? Td.x : 1e-4);
  float tZ = (sign(Td.z) * uHalfIn.y - lp.z) / (abs(Td.z) > 1e-4 ? Td.z : 1e-4);
  tX = tX > 0.0 ? tX : 1e3; tZ = tZ > 0.0 ? tZ : 1e3;
  float tHit = min(tF, min(tX, tZ));
  vec3 hp = lp + Td * tHit;
  float below = max(uWaterY - hp.y, 0.0);
  vec3 Lhit;
  if (tF <= min(tX, tZ)) {
    // floor: pale silt film over the stone, lit by the part of the sky the basin opening lets in (~45 %), times the
    // caustic network (the splat map, flat = 1)
    vec3 alb = texture2D(uStoneMap, hp.xz * uRep).rgb * uFloorTint;
    vec2 uvc = hp.xz / uHalfIn * 0.5 + 0.5;
    float ratio = dot(texture2D(uCaustic, uvc).rgb, vec3(0.3, 0.45, 0.25)) * uCausScale / max(uCausFlat, 1e-4);
    float edge = smoothstep(0.0, 0.06, min(uHalfIn.x - abs(hp.x), uHalfIn.y - abs(hp.z)));   // corners get less sky
    Lhit = alb * uIrr * (0.6 * mix(0.6, 1.0, edge) / 3.14159265) * clamp(ratio, 0.3, 3.0);
  } else {
    // walls under water: green film, lit by the sky through the opening and by the pale floor's bounce; less deeper down
    // (from the trough view ~3/4 of the refracted rays end on the far wall, so this is most of what the water shows)
    vec2 wuv = vec2(hp.x + hp.z, hp.y) * uRep;
    vec3 alb = texture2D(uStoneMap, wuv).rgb * uWallTint;
    float up = clamp((hp.y - uFloorY) / max(uWaterY - uFloorY, 1e-3), 0.0, 1.0);
    Lhit = alb * uIrr * (mix(0.22, 0.4, up) / 3.14159265);
  }
  vec3 Tv = exp(-uSigma * (tHit + below));   // down the view ray, and the light down to the hit point
  vec3 body = uIrr * vec3(0.004, 0.007, 0.007) / 3.14159265;
  // where the jet lands: a patch of foam (air carried down by the jet, bubbles rising back) and a small splash ring
  // that keeps leaving the impact point; white water ≈ albedo 0.5 under the half sky it sees ⇒ ≈ 0.4 L_sky
  float rp = length(p - uPourW);
  float churn = 0.55 + 0.45 * wNoised((p - uPourW) * 90.0 + vec2(uTime * 7.0, -uTime * 5.0)).x;
  float bub = uPour * exp(-pow(rp / 0.03, 2.0)) * churn;
  float ringW = 0.0;
  for (int k = 0; k < 2; k++) {
    float ph = fract(uTime * 1.7 + 0.5 * float(k)), rr = 0.02 + 0.07 * ph;
    ringW += exp(-pow((rp - rr) / (0.004 + 0.006 * ph), 2.0)) * (1.0 - ph) * (0.6 + 0.4 * churn);
  }
  float foam = clamp(bub + 0.6 * uPour * ringW, 0.0, 1.0);
  vec3 col = F * refl + (1.0 - F) * (Lhit * Tv + (1.0 - Tv) * body);
  col = mix(col, uSkyRad * 0.4, foam);
  float a = 1.0;
  float ff = waterFogFactor();
  #ifdef USE_FOG
    col = (1.0 - ff) * col + ff * fogColor;
  #endif
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- caustic splat pass ------------------------------------------------------------------------------------------
const CAUS_VERT = /* glsl */ `
attribute vec2 aCell;                 // packet grid index
uniform float uTime, uRain, uPour, uDepth, uM, uPx, uPointSize, uFootM;
uniform vec2 uGrid, uMap, uHalf;      // grid size, map size (texels), half extent of the map in trough-local metres
uniform vec2 uPourW, uOrigin;         // world xz of the pour point and of the trough centre
uniform vec2 uRot;                    // cos, sin of the trough's yaw
uniform vec3 uSun;                    // world, towards the light
uniform vec3 uSigma;
varying vec3 vE;
${WATER_GLSL}
vec2 troughSlope(vec2 p, float fpm) { return pourSlope(p, uPourW, uTime, uPour, fpm) + rainSlope(p, uTime, uRain, fpm); }
vec2 toWorld(vec2 l) { return uOrigin + vec2(uRot.x * l.x + uRot.y * l.y, -uRot.y * l.x + uRot.x * l.y); }
vec2 toLocal(vec2 w) { vec2 d = w - uOrigin; return vec2(uRot.x * d.x - uRot.y * d.y, uRot.y * d.x + uRot.x * d.y); }
void main() {
  vec2 l = ((aCell + 0.5) / uGrid - 0.5) * 2.0 * uHalf * uM;
  // launch from where the refracted ray will land near this cell: shift back along the sun's horizontal direction
  vec3 dFlat = refract(-uSun, vec3(0.0, 1.0, 0.0), 1.0 / 1.333);
  vec2 shiftW = dFlat.xz * (uDepth / max(-dFlat.y, 1e-3));
  vec2 pw = toWorld(l) - shiftW;
  vec2 sl = troughSlope(pw, uFootM);
  vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));
  vec3 d = refract(-uSun, n, 1.0 / 1.333);
  float F = fresnelWater(max(dot(uSun, n), 0.0));
  float len = uDepth / max(-d.y, 1e-3);
  vec2 landL = toLocal(pw + d.xz * len);
  vE = (1.0 - F) * exp(-uSigma * len) * uM * uM * (uMap.x / uGrid.x) * (uMap.y / uGrid.y);
  gl_Position = vec4(landL / uHalf, 0.0, 1.0);
  gl_PointSize = uPointSize;
}`;
const CAUS_FRAG = /* glsl */ `
uniform float uPointSize;
varying vec3 vE;
void main() {
  vec2 q = 2.0 * gl_PointCoord - 1.0; float w = max(0.0, 1.0 - dot(q, q));
  float r = 0.5 * uPointSize;
  gl_FragColor = vec4(vE * w * w * 3.0 / (3.14159265 * r * r), 1.0);
}`;

export function create(ctx) {
  const { THREE, layout, renderer } = ctx;
  const TR = layout.trough, SP = TR.spout, TER = layout.terrain;
  const groundY = TER.height(TR.x, TR.z);
  const L = TR.w, D = TR.d, H = TR.h, wall = TR.wallT ?? 0.08;
  // r5: water 3 cm under the rim (layout 6 cm): a full trough, the water and its floor are seen from the trough view
  const innerL = L - 2 * wall, innerD = D - 2 * wall, floorY = H - TR.depth, waterLocalY = H - 0.03;
  const halfX = innerL / 2, halfZ = innerD / 2;
  const R = ctx.rng('trough');

  const group = new THREE.Group(); group.name = 'trough';
  group.position.set(TR.x, groundY, TR.z); group.rotation.y = TR.rot;
  ctx.scene.add(group); group.updateMatrixWorld(true);

  // ---- stone texture (tooled granite-like sandstone, wet) -----------------------------------------------------------
  const M = ctx.lib.matcore;
  const stoneBase = lin('#5b5a55'), stoneDark = lin('#3c3d3c'), algae = lin('#3d4a2c');
  // Dried water marks (recipe drying-ring-stains): splashes, not a grid. A few lanes (where the jet splashes and the
  // overflow runs); along each a main stain, neighbours and small satellites, every one with its own radius, rim width,
  // settled side, number of receding steps and strength; overlaps allowed; large areas carry none. Seeded.
  const stains = [];
  {
    const nLanes = 3 + Math.floor(R() * 3);
    for (let l = 0; l < nLanes; l++) {
      const u0 = R(), v0 = R(), ang = R() * Math.PI * 2, len = 0.08 + 0.25 * R();
      const n = 2 + Math.floor(R() * R() * 14);                       // 2..15 per lane, most lanes few
      for (let i = 0; i < n; i++) {
        const along = (R() - 0.3) * len, off = (R() - 0.5) * 0.05;
        const main = i === 0;
        stains.push({ u: u0 + Math.cos(ang) * along - Math.sin(ang) * off, v: v0 + Math.sin(ang) * along + Math.cos(ang) * off,
          r: main ? 0.025 + 0.035 * R() : 0.004 + 0.016 * R() * R(), a0: R() * 6.283, key: R() * 50,
          rim: 0.35 + 0.65 * R(), steps: Math.floor(R() * 4.99), ecc: 0.75 + 0.5 * R() });
      }
    }
  }
  const sq = (x) => x * x;
  const stainAt = (u, v) => {
    let dep = 0;
    for (const st of stains) {
      let du = u - st.u, dv = v - st.v; du -= Math.round(du); dv -= Math.round(dv);       // tile-wrapped
      const qx = du / st.r, qy = dv / (st.r * st.ecc), r = Math.hypot(qx, qy);
      if (r > 1.25) continue;
      const a = Math.atan2(qy, qx), lo = M.gnoise(qx * 2 + st.key, qy * 2, 64, 64, 77);
      const d = r - 1 + 0.12 * (lo - 0.5) + 0.02 * Math.cos(3 * a + st.key);
      const settled = 0.5 + 0.5 * Math.cos(a - st.a0), w = 0.03 + 0.07 * settled;
      let s = Math.exp(-sq(d / w)) * (0.4 + 0.5 * settled) * st.rim;
      for (let k = 1; k <= st.steps; k++) {
        const dk = d + k * (0.05 + 0.012 * Math.sin(2 * a + st.key));
        s += 0.3 * st.rim * Math.exp(-sq(dk / 0.02)) * M.smoothstep(0.35 + 0.04 * k, 0.65, lo);
      }
      s += 0.05 * (1 - M.smoothstep(-0.04, 0, d));                                     // faint veil inside
      dep = Math.max(dep, s) + 0.25 * Math.min(dep, s);                                 // overlaps add, but not linearly
    }
    return Math.min(1, dep);
  };
  // stains are kept apart: round 2 put them on every face, and on the outer walls they read as rain rings drawn on stone.
  // Splashes land and dry on the top of the rim; the walls get the clean stone.
  const BS = 256, stainMap = new Float32Array(BS * BS);
  const bake = M.bakeSurface((u, v) => {
    const big = M.fbm(u, v, { per: 3, octaves: 4, seed: 11 });
    const fine = M.fbm(u, v, { per: 24, octaves: 3, seed: 5 });
    // round 5 ("a rounded plastic tub"): a granular stone. Grains at two sizes (pale feldspar-like, dark ferromagnesian
    // specks, the matrix between), small dark pits where grains have weathered out, and the mason's dressing:
    // fine parallel chisel striations (batted finish, ~7 mm apart, near-vertical on the walls, direction and pitch
    // changing from patch to patch), on top of the coarser pointed-chisel grooves
    const g1 = M.hash2(Math.floor(u * 256), Math.floor(v * 256), 9), g2 = M.hash2(Math.floor(u * 128), Math.floor(v * 128), 13);
    const band = M.gnoise(u * 6, v * 6, 6, 6, 21), patch = M.gnoise(u * 4, v * 4, 4, 4, 33);
    const th = 0.6 + 1.6 * patch, t = (u * Math.cos(th) + v * Math.sin(th)) * (38 + 18 * band);
    const keep = M.smoothstep(0.38, 0.6, M.gnoise(u * 5, v * 5, 5, 5, 45));
    const groove = Math.pow(Math.abs(Math.sin(t * Math.PI + band * 6)), 6) * M.smoothstep(0.35, 0.7, M.gnoise(u * 18, v * 30, 18, 30, 4)) * keep;
    const ths = Math.PI / 2 + 0.25 * (M.gnoise(u * 3, v * 3, 3, 3, 61) - 0.5);
    const ts = (u * Math.cos(ths) + v * Math.sin(ths)) * 72;
    const striaBreak = M.smoothstep(0.3, 0.55, M.gnoise(u * 10, v * 40, 10, 40, 63)) * (1 - 0.7 * keep);
    const stria = Math.pow(Math.max(0, Math.sin(ts * Math.PI * 2 + 3 * M.gnoise(u * 8, v * 8, 8, 8, 67))), 10) * striaBreak;
    const vo = M.voronoi(u, v, { per: 44, jitter: 0.8, seed: 71 });
    const pit = vo.id < 0.22 ? 1 - M.smoothstep(0.08, 0.16 + 0.14 * ((vo.id * 7.31) % 1), vo.f1) : 0;
    let c = M.mix3(stoneDark, stoneBase, 0.3 + 0.7 * big);
    const gk = g1 > 0.9 ? 1.32 : g1 < 0.1 ? 0.62 : 0.9 + 0.2 * g2;                 // grains
    c = [c[0] * gk, c[1] * gk, c[2] * gk * 0.98];
    c = M.mix3(c, [c[0] * 0.62, c[1] * 0.62, c[2] * 0.62], 0.5 * fine * fine);
    c = M.mix3(c, [c[0] * 0.78, c[1] * 0.78, c[2] * 0.78], 0.5 * stria + 0.35 * groove);
    c = M.mix3(c, [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], pit);
    stainMap[Math.floor(v * BS) * BS + Math.floor(u * BS)] = stainAt(u, v);
    return { albedo: c, height: 0.5 + 0.18 * (big - 0.5) + 0.12 * (fine - 0.5) + 0.03 * (g1 - 0.5) - 0.07 * groove - 0.05 * stria - 0.2 * pit,
      rough: Math.min(1, 0.6 + 0.18 * fine + 0.1 * (g2 - 0.5) + 0.15 * pit) };
  }, BS, { bumpStrength: 3.5 });
  const rimAlbedo = new Uint8ClampedArray(bake.albedo);
  {
    const s2l = (b) => { const x = b / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    const l2s = (x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
    const dc = [0.42, 0.41, 0.38];
    for (let i = 0; i < BS * BS; i++) {
      const k = 0.55 * stainMap[i];
      if (k <= 0) continue;
      for (let c = 0; c < 3; c++) rimAlbedo[i * 4 + c] = l2s(s2l(bake.albedo[i * 4 + c]) * (1 - k) + dc[c] * k);
    }
  }
  const mkTex = (data, srgb) => {
    const tx = new THREE.DataTexture(data, bake.size, bake.size, THREE.RGBAFormat);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(STONE_REP, STONE_REP); tx.anisotropy = 4;
    tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.needsUpdate = true; return tx;
  };
  const albedoTex = mkTex(bake.albedo, true), ormTex = mkTex(bake.orm, false), normTex = mkTex(bake.normal, false), rimTex = mkTex(rimAlbedo, true);
  const stoneParams = { map: albedoTex, roughnessMap: ormTex, aoMap: ormTex, normalMap: normTex, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 1, metalness: 0 };
  const stoneMat = ctx.materials.register('troughStone', new THREE.MeshStandardMaterial({ ...stoneParams, color: new THREE.Color(0.82, 0.82, 0.8) }), ['stone']);
  const rimMat = ctx.materials.register('troughRim', new THREE.MeshStandardMaterial({ ...stoneParams, map: rimTex, color: new THREE.Color(0.82, 0.82, 0.8) }), ['stone']);
  // inside below the waterline: darker, greener (algae film), smoother
  const innerMat = ctx.materials.register('troughStoneInner', new THREE.MeshStandardMaterial({ ...stoneParams, color: new THREE.Color(0.8, 0.86, 0.68), roughness: 0.75 }), ['stone']);
  void algae;
  // damp wicking up from the wet ground (darker, smoother, a little green, ragged top 8–20 cm up) and crustose lichen
  // in patches on the upper outer faces and the rim (pale grey-green, matte). World-space noise: no tiling, no seams.
  const weatherU = { uGroundY: { value: groundY } };
  const weather = (mat) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, weatherU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvStW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vStW; uniform float uGroundY;
float stH(vec3 c) { vec3 q = fract(c * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float stN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(stH(i), stH(i + vec3(1,0,0)), f.x), mix(stH(i + vec3(0,1,0)), stH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(stH(i + vec3(0,0,1)), stH(i + vec3(1,0,1)), f.x), mix(stH(i + vec3(0,1,1)), stH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
float stHgt = vStW.y - uGroundY;
float stN1 = stN(vStW * 9.0) * 0.6 + stN(vStW * 23.0) * 0.4;
float stDamp = 1.0 - smoothstep(-0.03, 0.03, stHgt - (0.08 + 0.12 * stN1));
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.56, 0.46), stDamp);
float stN2 = stN(vStW * 38.0 + 7.0) * 0.6 + stN(vStW * 110.0) * 0.4;
float stLich = smoothstep(0.66, 0.7, stN2) * smoothstep(0.35, 0.55, stHgt) * smoothstep(0.35, 0.6, stN(vStW * 6.0 + 3.0));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.16, 0.125) * (0.8 + 0.4 * stN(vStW * 240.0)), 0.6 * stLich);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.42, 0.85 * stDamp);
roughnessFactor = mix(roughnessFactor, 0.95, stLich);`);
    };
    mat.customProgramCacheKey = () => 'troughWeather-v1';
  };
  weather(stoneMat); weather(rimMat);

  // ---- basin geometry: walls (ring extruded) + base block, both bevelled; y up in the group ------------------------
  const rr = (w, d, r) => {
    const s = new THREE.Shape(), x = w / 2, z = d / 2;
    s.moveTo(-x + r, -z); s.lineTo(x - r, -z); s.quadraticCurveTo(x, -z, x, -z + r); s.lineTo(x, z - r); s.quadraticCurveTo(x, z, x - r, z);
    s.lineTo(-x + r, z); s.quadraticCurveTo(-x, z, -x, z - r); s.lineTo(-x, -z + r); s.quadraticCurveTo(-x, -z, -x + r, -z);
    return s;
  };
  // round 5 ("a rounded plastic tub"): one block of stone from the ground to the rim (round 4 stacked two bevelled
  // extrusions, and the groove between them read as the moulded lip of a plastic tub), a crisp 1 cm chamfer on every
  // arris, near-square corners, a few chipped corners and arris spalls, and the faces a little out of true (hand-dressed).
  const bev = 0.01;
  const rrDiv = (w, d, r, step) => {      // rounded rectangle with the straight runs split every `step` (vertices for chips)
    const s = new THREE.Shape(), x = w / 2, z = d / 2;
    const run = (x0, z0, x1, z1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step)); for (let k = 1; k <= n; k++) s.lineTo(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n); };
    s.moveTo(-x + r, -z); run(-x + r, -z, x - r, -z); s.quadraticCurveTo(x, -z, x, -z + r); run(x, -z + r, x, z - r); s.quadraticCurveTo(x, z, x - r, z);
    run(x - r, z, -x + r, z); s.quadraticCurveTo(-x, z, -x, z - r); run(-x, z - r, -x, -z + r); s.quadraticCurveTo(-x, -z, -x + r, -z);
    return s;
  };
  const outer = rrDiv(L - 2 * bev, D - 2 * bev, 0.012, 0.045);
  const holeShape = rr(innerL + 2 * bev, innerD + 2 * bev, 0.03);
  outer.holes.push(new THREE.Path(holeShape.getPoints(4).reverse()));
  const wallH = H + 0.03;
  const wallGeo = new THREE.ExtrudeGeometry(outer, { depth: wallH - 2 * bev, steps: Math.ceil(wallH / 0.045), bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 1, curveSegments: 3 });
  wallGeo.rotateX(-Math.PI / 2); wallGeo.translate(0, bev - 0.03, 0);       // from 3 cm under the ground to the rim
  const baseGeo = new THREE.BoxGeometry(innerL + 0.03, floorY + 0.03, innerD + 0.03); baseGeo.translate(0, (floorY - 0.03) / 2, 0);
  // chips: seeded points on the outer top arris (most at the corners, where real troughs get knocked) and a few on the
  // vertical corner arrises; vertices within the chip radius move into the stone (down and in), the flat-shaded facets
  // that result read as conchoidal spalls
  const chips = [];
  {
    const cx = L / 2, cz = D / 2;
    const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [sx, sz] of corners) if (R() < 0.75) chips.push({ x: sx * cx, y: H - 0.005, z: sz * cz, r: 0.035 + 0.04 * R(), d: 0.012 + 0.018 * R(), in: [-sx * 0.55, -0.6, -sz * 0.55] });
    for (let k = 0; k < 5; k++) {
      const alongX = R() < 0.7, sgn = R() < 0.5 ? -1 : 1, f = (R() - 0.5) * 0.85;
      const x = alongX ? f * L : sgn * cx, z = alongX ? sgn * cz : f * D;
      chips.push({ x, y: H - 0.005, z, r: 0.025 + 0.03 * R(), d: 0.006 + 0.012 * R(), in: alongX ? [0, -0.65, -sgn * 0.75] : [-sgn * 0.75, -0.65, 0] });
    }
    for (let k = 0; k < 2; k++) {
      const [sx, sz] = corners[Math.floor(R() * 4)];
      chips.push({ x: sx * cx, y: 0.12 + R() * (H - 0.25), z: sz * cz, r: 0.03 + 0.03 * R(), d: 0.008 + 0.012 * R(), in: [-sx * 0.7, 0, -sz * 0.7] });
    }
    for (const c of chips) { const l = Math.hypot(...c.in); c.in = c.in.map((q) => q / l); }
  }
  {
    const p = wallGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // the geometry is not indexed: the same corner appears in several triangles, so every random value must come from
      // the position, never from the vertex index (or the faces would tear apart)
      const hq = M.hash2(Math.round(x * 2000), Math.round(y * 2000) * 31 + Math.round(z * 2000), 5);
      const outerSide = Math.abs(x) > halfX + 0.02 || Math.abs(z) > halfZ + 0.02;
      if (!outerSide) continue;
      for (const c of chips) {
        const dd = Math.hypot(x - c.x, y - c.y, z - c.z);
        if (dd >= c.r) continue;
        const k = Math.pow(1 - (dd / c.r) ** 2, 1.5) * c.d * (0.75 + 0.5 * hq);
        x += c.in[0] * k; y += c.in[1] * k; z += c.in[2] * k;
      }
      // faces slightly out of true: ±1.5 mm, low frequency (hand-dressed, not machined)
      const w = 0.0015 * (M.gnoise(x * 6 + 3, y * 6 + z * 4, 64, 64, 81) - 0.5) * 2;
      if (Math.abs(x) > halfX + 0.02) x += Math.sign(x) * w; else z += Math.sign(z) * w;
      p.setXYZ(i, x, y, z);
    }
  }
  for (const g of [wallGeo, baseGeo]) { g.setAttribute('uv2', g.attributes.uv); g.computeVertexNormals(); }
  const wallMesh = new THREE.Mesh(wallGeo, [rimMat, stoneMat]), baseMesh = new THREE.Mesh(baseGeo, stoneMat);   // ExtrudeGeometry: group 0 caps, 1 sides
  for (const m of [wallMesh, baseMesh]) { m.castShadow = true; m.receiveShadow = true; m.userData.solid = true; group.add(m); }

  // ---- floor with caustics (MeshStandardMaterial patch) --------------------------------------------------------------
  const cs = Math.max(32, Math.min(256, ctx.quality.causticSize ?? 128));
  const mapW = cs, mapH = Math.max(16, Math.round(cs / 2));
  const floatOK = !!renderer.extensions.get('EXT_color_buffer_float') || !!renderer.extensions.get('EXT_color_buffer_half_float');
  const causRT = new THREE.WebGLRenderTarget(mapW, mapH, { type: floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  const causScale = floatOK ? 1 : 0.25;            // 8-bit fallback: store a quarter, the receiver scales back
  const floorUniforms = {
    uCaustic: { value: causRT.texture }, uCausHalf: { value: new THREE.Vector2(halfX, halfZ) }, uCausFlat: { value: 1 },
    uCausScale: { value: 1 / causScale }, uKeyE: { value: new THREE.Vector3() }, uKeyDirL: { value: new THREE.Vector3(0, 1, 0) },
    uRimY: { value: H - floorY }, uInner: { value: new THREE.Vector2(halfX, halfZ) }, uCausOn: { value: 1 },
    uTroughInv: { value: new THREE.Matrix4() },
  };
  // floor: a film of fine pale silt settles on the stone (albedo ≈ 0.2 instead of the bare wet stone's 0.06), so the floor
  // and its caustics read through the water; round 2's greener, darker floor made the basin an opaque dark slab
  const floorMat = ctx.materials.register('troughFloorCaustics', new THREE.MeshStandardMaterial({ ...stoneParams, color: new THREE.Color(1.9, 1.85, 1.55), roughness: 0.8 }), ['stone']);
  floorMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floorUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCausW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCausW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vCausW;
uniform sampler2D uCaustic; uniform vec2 uCausHalf, uInner; uniform float uCausFlat, uCausScale, uRimY, uCausOn;
uniform vec3 uKeyE, uKeyDirL; uniform mat4 uTroughInv;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 lp = (uTroughInv * vec4(vCausW, 1.0)).xyz;               // trough-local position on the floor
  vec2 uvc = lp.xz / uCausHalf * 0.5 + 0.5;
  vec3 cau = texture2D(uCaustic, uvc).rgb * uCausScale;
  // the rim's shadow on the floor, analytic: follow the ray to the light up to the rim height
  vec2 q = lp.xz + uKeyDirL.xz / max(uKeyDirL.y, 0.05) * uRimY;
  float lit = (1.0 - smoothstep(uInner.x - 0.02, uInner.x + 0.01, abs(q.x))) * (1.0 - smoothstep(uInner.y - 0.02, uInner.y + 0.01, abs(q.y)));
  vec3 ratio = cau / max(uCausFlat, 1e-4);
  totalEmissiveRadiance += uCausOn * diffuseColor.rgb * RECIPROCAL_PI * uKeyE * max(uKeyDirL.y, 0.0) * lit * clamp(ratio - 1.0, -1.0, 12.0);
}`);
  };
  floorMat.customProgramCacheKey = () => 'troughFloorCaustics-v1';
  const floorGeo = new THREE.ShapeGeometry(rr(innerL + 0.02, innerD + 0.02, 0.05), 6);
  floorGeo.rotateX(-Math.PI / 2); floorGeo.translate(0, floorY + 0.002, 0);
  {
    const p = floorGeo.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i); uv[i * 2 + 1] = p.getZ(i); }
    floorGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const floorMesh = new THREE.Mesh(floorGeo, floorMat); floorMesh.receiveShadow = true;
  group.add(floorMesh);
  // inner wall lining below the waterline (algae film): thin inset box sides
  {
    const h = waterLocalY - floorY + 0.01, gs = [];
    const side = (w, rotY, x, z) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(rotY); g.translate(x, floorY + h / 2, z); gs.push(g); };
    side(innerL, 0, 0, -halfZ + 0.0015); side(innerL, Math.PI, 0, halfZ - 0.0015);
    side(innerD, Math.PI / 2, -halfX + 0.0015, 0); side(innerD, -Math.PI / 2, halfX - 0.0015, 0);
    for (const g of gs) {
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + p.getZ(i), p.getY(i));
    }
    // all four planes face inwards (PlaneGeometry faces +z, rotated so its normal points into the basin)
    const lining = new THREE.Mesh(mergeSimple(THREE, gs), innerMat);
    lining.receiveShadow = true; group.add(lining);
  }

  // pale mineral band at the waterline: carbonate left where the level rises and falls (a few mm under, ~2 cm above),
  // its upper edge ragged, densest just above the mean level. Thin planes inset from the walls, alpha-mapped.
  const bandAlphaData = new Uint8Array(256 * 16 * 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 256; x++) {
    const u = x / 256, v = (y + 0.5) / 16;                   // v: 0 bottom (6 mm under water) .. 1 top (22 mm over)
    const top = 0.55 + 0.3 * M.gnoise(u * 24, 0.5, 24, 4, 91) + 0.1 * M.gnoise(u * 90, 1.5, 90, 4, 17);
    const dens = M.smoothstep(top, top - 0.3, v) * M.smoothstep(0.0, 0.25, v) * (0.55 + 0.45 * M.gnoise(u * 40, v * 3, 40, 3, 5));
    const i = (y * 256 + x) * 4, a8 = Math.round(255 * Math.min(1, dens * 1.2));
    bandAlphaData[i] = bandAlphaData[i + 1] = bandAlphaData[i + 2] = a8; bandAlphaData[i + 3] = 255;
  }
  const bandAlpha = new THREE.DataTexture(bandAlphaData, 256, 16, THREE.RGBAFormat);
  bandAlpha.wrapS = THREE.RepeatWrapping; bandAlpha.magFilter = THREE.LinearFilter; bandAlpha.minFilter = THREE.LinearMipmapLinearFilter;
  bandAlpha.generateMipmaps = true; bandAlpha.needsUpdate = true;
  const bandMat = ctx.materials.register('troughMineralBand', new THREE.MeshStandardMaterial({ color: new THREE.Color(0.36, 0.35, 0.31), roughness: 0.95,
    metalness: 0, alphaMap: bandAlpha, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), ['stone']);
  {
    const b0 = waterLocalY - 0.006, bh = 0.028, gs = [];
    const side = (w, rotY, x, z) => { const g2 = new THREE.PlaneGeometry(w, bh); g2.rotateY(rotY); g2.translate(x, b0 + bh / 2, z); gs.push(g2); };
    side(innerL, 0, 0, -halfZ + 0.0025); side(innerL, Math.PI, 0, halfZ - 0.0025);
    side(innerD, Math.PI / 2, -halfX + 0.0025, 0); side(innerD, -Math.PI / 2, halfX - 0.0025, 0);
    for (const g2 of gs) { const p = g2.attributes.position, uv = g2.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) * 0.9, (p.getY(i) - b0) / bh); }
    const band = new THREE.Mesh(mergeSimple(THREE, gs), bandMat);
    band.name = 'troughMineralBand'; band.renderOrder = 1; band.receiveShadow = true; group.add(band);
  }

  // ---- water surface ------------------------------------------------------------------------------------------------
  // pour point: where the jet meets the water (computed with the jet below)
  const outletW = new THREE.Vector3(...SP.outlet), fromW = new THREE.Vector3(...SP.from);
  const dirH = new THREE.Vector3(outletW.x - fromW.x, 0, outletW.z - fromW.z).normalize();
  const slope = (outletW.y - fromW.y) / Math.hypot(outletW.x - fromW.x, outletW.z - fromW.z);
  const vh = 0.38, vy0 = vh * slope;                                       // leaves the lip along the flume
  const waterW = groundY + waterLocalY;
  const g = 9.81, dy = outletW.y - 0.012 - waterW;
  const tLand = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * dy)) / g;
  const jetAt = (tau) => new THREE.Vector3(outletW.x + dirH.x * vh * tau, outletW.y - 0.012 + vy0 * tau - 0.5 * g * tau * tau, outletW.z + dirH.z * vh * tau);
  const pourW = jetAt(tLand);

  const wUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uRain: { value: ctx.env.rain }, uPour: { value: 1 }, uDepth: { value: waterLocalY - floorY },
    uPourW: { value: new THREE.Vector2(pourW.x, pourW.z) }, uSkyRad: { value: new THREE.Vector3(0.05, 0.06, 0.075) },
    uSigma: { value: new THREE.Vector3(...SIGMA) },
    // r5: the basin under the water, traced through the refracted ray (see WATER_FRAG)
    uFloorY: { value: floorY }, uWaterY: { value: waterLocalY }, uHalfIn: { value: new THREE.Vector2(halfX, halfZ) }, uRep: { value: STONE_REP },
    uInv: { value: new THREE.Matrix4().copy(group.matrixWorld).invert() }, uStoneMap: { value: albedoTex }, uCaustic: { value: causRT.texture },
    uCausFlat: { value: 1 }, uCausScale: { value: 1 / causScale }, uIrr: { value: new THREE.Vector3(0.15, 0.18, 0.22) },
    uFloorTint: { value: new THREE.Vector3(2.4, 2.3, 1.95) }, uWallTint: { value: new THREE.Vector3(0.85, 0.92, 0.7) },
  }]);
  // merge() clones its uniforms: render-target textures come back null, data textures as copies; set the real ones
  wUniforms.uCaustic.value = causRT.texture; wUniforms.uStoneMap.value = albedoTex;
  const waterMat = ctx.materials.register('troughWater', new THREE.ShaderMaterial({ name: 'troughWater', vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
    uniforms: wUniforms, fog: true, transparent: true, depthWrite: true, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }), ['water', 'liquid']);
  const springWaterMat = ctx.materials.register('springWater', waterMat.clone(), ['water', 'liquid']); springWaterMat.name = 'springWater';
  springWaterMat.uniforms.uSkyRad.value = wUniforms.uSkyRad.value; springWaterMat.uniforms.uIrr.value = wUniforms.uIrr.value;
  springWaterMat.uniforms.uStoneMap.value = albedoTex; springWaterMat.uniforms.uCaustic.value = causRT.texture;
  const waterGeo = new THREE.ShapeGeometry(rr(innerL + 0.004, innerD + 0.004, 0.022), 6);
  waterGeo.rotateX(-Math.PI / 2); waterGeo.translate(0, waterLocalY, 0);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat); waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // ---- flume (wood) on trestles ---------------------------------------------------------------------------------------
  const woodBake = M.bakeSurface((u, v) => {
    const grain = M.fbm(u, v, { per: [2, 40], octaves: 4, seed: 31 }), knot = M.fbm(u, v, { per: 4, octaves: 3, seed: 2 });
    const c = M.mix3(lin('#3e342b'), lin('#5b4c3e'), 0.3 + 0.7 * grain * (0.7 + 0.3 * knot));
    return { albedo: c, height: 0.5 + 0.3 * (grain - 0.5), rough: 0.7 + 0.15 * grain };
  }, 128, { bumpStrength: 2 });
  const woodTex = (data, srgb) => { const tx = new THREE.DataTexture(data, 128, 128, THREE.RGBAFormat); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.needsUpdate = true; return tx; };
  const woodMat = ctx.materials.register('flumeWood', new THREE.MeshStandardMaterial({ map: woodTex(woodBake.albedo, true), roughnessMap: woodTex(woodBake.orm, false), normalMap: woodTex(woodBake.normal, false), roughness: 1, metalness: 0 }), ['wood']);
  const flume = new THREE.Group(); flume.name = 'flume';
  const fl = new THREE.Vector3().subVectors(outletW, fromW), flen = fl.length();
  const chW = SP.width ?? 0.14, chD = SP.depth ?? 0.1, pt = 0.022;
  const boxUV = (w, h, d) => { const gg = new THREE.BoxGeometry(w, h, d); const p = gg.attributes.position, uv = gg.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i) * 0.3) * 0.8, (p.getY(i) + p.getZ(i)) * 2.0); return gg; };
  const parts = [];
  // channel built along +x from 0 (from) to flen (outlet); bottom below the water line, sides up
  const bottom = boxUV(flen + 0.02, pt, chW + 2 * pt); bottom.translate(flen / 2 - 0.01, -chD / 2 - pt / 2, 0); parts.push(bottom);
  for (const s of [-1, 1]) { const sd = boxUV(flen + 0.02, chD + pt, pt); sd.translate(flen / 2 - 0.01, -pt / 2, s * (chW / 2 + pt / 2)); parts.push(sd); }
  const chanGeo = mergeSimple(THREE, parts);
  const chan = new THREE.Mesh(chanGeo, woodMat); chan.castShadow = true; chan.receiveShadow = true;
  // orient: +x along the flume, y up (small pitch)
  const xAxis = fl.clone().normalize(), zAxis = new THREE.Vector3().crossVectors(xAxis, new THREE.Vector3(0, 1, 0)).normalize(), yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);
  const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  chan.quaternion.setFromRotationMatrix(basis);
  // the lip of the channel at the outlet: water surface level inside is chD/2 - 0.03 below the side tops; outlet is the water exit
  chan.position.copy(fromW).add(new THREE.Vector3(0, chD / 2 - 0.035, 0));
  flume.add(chan);
  // trestles: two posts and a cross bar at three stations, down into the ground
  const posts = [];
  for (const f of [0.06, 0.5, 0.9]) {
    const c = new THREE.Vector3().lerpVectors(fromW, outletW, f);
    const under = c.y - 0.035 - pt;                          // underside of the channel bottom
    for (const s of [-1, 1]) {
      const px = c.x + zAxis.x * s * (chW / 2 + pt + 0.032), pz = c.z + zAxis.z * s * (chW / 2 + pt + 0.032), gy = TER.height(px, pz) - 0.15;
      const hgt = under - gy;
      const post = boxUV(0.06, hgt, 0.06); post.translate(px, gy + hgt / 2, pz); posts.push(post);
    }
    const bar = boxUV(0.05, 0.05, chW + 0.22);
    bar.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(zAxis.x, zAxis.z)));
    bar.translate(c.x, under - 0.025, c.z); posts.push(bar);
  }
  // keep the trestle near the trough clear of the basin
  const postGeo = mergeSimple(THREE, posts);
  const postMesh = new THREE.Mesh(postGeo, woodMat); postMesh.castShadow = true; postMesh.receiveShadow = true;
  flume.add(postMesh);
  // spring box at the upstream end: a stone header basin the spring fills, the flume leaves over a notch in its rim
  // (round 2: the flume read as a beam running into the trees with no source)
  const springGeos = [];
  {
    const gyS = TER.height(fromW.x, fromW.z), bw = 0.62, bd = 0.62, top = fromW.y + 0.03 - gyS;
    const shp = rr(bw, bd, 0.04);
    shp.holes.push(new THREE.Path(rr(bw - 0.16, bd - 0.16, 0.03).getPoints(6).reverse()));
    const wg = new THREE.ExtrudeGeometry(shp, { depth: top + 0.12, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1, curveSegments: 4 });
    wg.rotateX(-Math.PI / 2); wg.translate(0, -0.12, 0);
    const bg = new THREE.BoxGeometry(bw - 0.1, 0.1, bd - 0.1); bg.translate(0, top - 0.42, 0);   // inner floor 0.4 m down
    const ws = new THREE.ShapeGeometry(rr(bw - 0.15, bd - 0.15, 0.03), 4); ws.rotateX(-Math.PI / 2); ws.translate(0, top - 0.035, 0);
    for (const g2 of [wg, bg]) { g2.setAttribute('uv2', g2.attributes.uv); g2.computeVertexNormals(); }
    const sb = new THREE.Group(); sb.name = 'springBox';
    sb.position.set(fromW.x, gyS, fromW.z); sb.rotation.y = Math.atan2(-xAxis.z, xAxis.x);
    const wm = new THREE.Mesh(wg, stoneMat), fm = new THREE.Mesh(bg, innerMat), sw = new THREE.Mesh(ws, springWaterMat);
    wm.castShadow = wm.receiveShadow = true; fm.receiveShadow = true; sw.renderOrder = 2; wm.userData.solid = true;
    sb.add(wm, fm, sw); flume.add(sb);
    sb.updateMatrixWorld(true);
    const su = springWaterMat.uniforms;
    su.uInv.value.copy(sb.matrixWorld).invert(); su.uHalfIn.value.set((bw - 0.1) / 2, (bd - 0.1) / 2);
    su.uFloorY.value = top - 0.37; su.uWaterY.value = top - 0.035; su.uCausScale.value = 0;
    springGeos.push(wg, bg, ws);
  }
  ctx.scene.add(flume);

  // ---- flowing water: sheet in the flume + the jet ------------------------------------------------------------------
  const FLOW_VERT = /* glsl */ `
attribute vec2 aFlow;      // x: metres along the flow, y: around / across (0..1)
attribute float aSpeed;    // local speed (m/s)
varying vec2 vFlow; varying float vSpeed; varying vec3 vWorld, vN;
#include <fog_pars_vertex>
void main() { vFlow = aFlow; vSpeed = aSpeed; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
  const FLOW_FRAG = /* glsl */ `
uniform float uTime, uOpacity, uJet; uniform vec3 uSkyRad;
varying vec2 vFlow; varying float vSpeed; varying vec3 vWorld, vN;
#include <fog_pars_fragment>
${WATER_GLSL}
void main() {
  float s = vFlow.x - uTime * vSpeed;
  float streak = wNoised(vec2(s * 9.0, vFlow.y * 14.0)).x * 0.6 + wNoised(vec2(s * 23.0, vFlow.y * 31.0)).x * 0.4;
  vec3 V = normalize(cameraPosition - vWorld); vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float F = fresnelWater(abs(dot(N, V)));
  // a thin clear stream: the surroundings seen through it, edges mirroring the sky (Fresnel → 1 at the silhouette),
  // white where it is aerated. The falling jet takes in air as it falls and breaks up (round 2's clear, 30 % opaque jet
  // was darker than the wall behind it, so no water was seen falling): aerated water is a white scatterer, albedo
  // ≈ 0.5 under the half sky it sees ⇒ ≈ 0.4 L_sky; never brighter than the sky
  float aer = uJet * mix(0.3, 0.9, smoothstep(0.0, 0.3, vFlow.x));
  float foamy = max(aer * smoothstep(0.3, 0.75, streak), 0.6 * aer);
  vec3 col = uSkyRad * (0.06 + 0.9 * F + 0.35 * smoothstep(0.6, 0.9, streak) + 0.45 * foamy);
  float a = clamp(uOpacity * (0.3 + 0.5 * F + 0.3 * smoothstep(0.55, 0.9, streak)) + 0.55 * foamy, 0.0, 0.92);
  gl_FragColor = vec4(col * a, a);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
  const fUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uOpacity: { value: 1 }, uJet: { value: 0 }, uSkyRad: { value: new THREE.Vector3(0.05, 0.06, 0.075) } }]);
  const flowMat = ctx.materials.register('flowingWater', new THREE.ShaderMaterial({ name: 'flowingWater', vertexShader: FLOW_VERT, fragmentShader: FLOW_FRAG,
    uniforms: fUniforms, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), ['water', 'liquid']);
  // sheet in the channel (in the channel's local frame)
  {
    const gg = new THREE.PlaneGeometry(flen, chW - 0.004, 24, 1); gg.rotateX(-Math.PI / 2); gg.translate(flen / 2, -chD / 2 + 0.05, 0);   // 5 cm of water, 5 cm of freeboard
    const p = gg.attributes.position, af = new Float32Array(p.count * 2), sp = new Float32Array(p.count).fill(vh);
    for (let i = 0; i < p.count; i++) { af[i * 2] = p.getX(i); af[i * 2 + 1] = p.getZ(i) / chW + 0.5; }
    gg.setAttribute('aFlow', new THREE.BufferAttribute(af, 2)); gg.setAttribute('aSpeed', new THREE.BufferAttribute(sp, 1));
    const sheet = new THREE.Mesh(gg, flowMat); sheet.renderOrder = 3; chan.add(sheet);
  }
  // jet: elliptic section, width narrowing as it speeds up (continuity: Q = v·A)
  const NJ = 28, NR = 10, jetPos = [], jetNrm = [], jetFlow = [], jetSpd = [], jetIdx = [];
  {
    let sAcc = 0, prev = null;
    for (let i = 0; i <= NJ; i++) {
      const tau = (i / NJ) * tLand * 1.04, c = jetAt(tau);
      const vel = new THREE.Vector3(dirH.x * vh, vy0 - g * tau, dirH.z * vh), sp = vel.length();
      if (prev) sAcc += c.distanceTo(prev); prev = c;
      const tdir = vel.clone().normalize(), side = new THREE.Vector3().crossVectors(tdir, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(side, tdir).normalize();
      const area = (SP.flow ?? 0.4) * 1e-3 / sp;              // m²
      const width = Math.min(chW * 0.8, Math.max(0.018, Math.sqrt(area * 6)));
      const thick = Math.max(0.003, area / width);
      for (let j = 0; j < NR; j++) {
        const a = (j / NR) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const pp = c.clone().addScaledVector(side, ca * width / 2).addScaledVector(up, sa * thick / 2);
        const nn = side.clone().multiplyScalar(ca / width).addScaledVector(up, sa / thick).normalize();
        jetPos.push(pp.x, pp.y, pp.z); jetNrm.push(nn.x, nn.y, nn.z); jetFlow.push(sAcc, j / NR); jetSpd.push(sp);
      }
    }
    for (let i = 0; i < NJ; i++) for (let j = 0; j < NR; j++) {
      const a = i * NR + j, b = i * NR + (j + 1) % NR, c2 = a + NR, d = b + NR;
      jetIdx.push(a, c2, b, b, c2, d);
    }
  }
  const jetGeo = new THREE.BufferGeometry();
  jetGeo.setAttribute('position', new THREE.Float32BufferAttribute(jetPos, 3));
  jetGeo.setAttribute('normal', new THREE.Float32BufferAttribute(jetNrm, 3));
  jetGeo.setAttribute('aFlow', new THREE.Float32BufferAttribute(jetFlow, 2));
  jetGeo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(jetSpd, 1));
  jetGeo.setIndex(jetIdx);
  const jetMat = flowMat.clone(); jetMat.name = 'spoutJet';
  const jUniforms = jetMat.uniforms; jUniforms.uJet.value = 1; jUniforms.uSkyRad.value = fUniforms.uSkyRad.value;   // same sky vector
  ctx.materials.register('spoutJet', jetMat, ['water', 'liquid']);
  const jet = new THREE.Mesh(jetGeo, jetMat); jet.renderOrder = 3; jet.name = 'spoutJet';
  ctx.scene.add(jet);

  ctx.claim('trough', group);
  ctx.claim('spout', flume);
  ctx.claim('spout', jet);

  // ---- caustic pass ----------------------------------------------------------------------------------------------------
  const GX = mapW, GY = mapH;
  const cells = new Float32Array(GX * GY * 2);
  for (let y = 0, k = 0; y < GY; y++) for (let x = 0; x < GX; x++, k++) { cells[k * 2] = x; cells[k * 2 + 1] = y; }
  const cGeo = new THREE.BufferGeometry();
  cGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GX * GY * 3), 3));
  cGeo.setAttribute('aCell', new THREE.BufferAttribute(cells, 2));
  const cosR = Math.cos(TR.rot), sinR = Math.sin(TR.rot);
  const cUniforms = {
    uTime: { value: 0 }, uRain: { value: ctx.env.rain }, uPour: { value: 1 }, uDepth: { value: waterLocalY - floorY }, uM: { value: 1.25 },
    uPx: { value: 0 }, uPointSize: { value: 5 }, uFootM: { value: (2 * halfX) / mapW },
    uGrid: { value: new THREE.Vector2(GX, GY) }, uMap: { value: new THREE.Vector2(mapW, mapH) }, uHalf: { value: new THREE.Vector2(halfX, halfZ) },
    uPourW: { value: new THREE.Vector2(pourW.x, pourW.z) }, uOrigin: { value: new THREE.Vector2(TR.x, TR.z) }, uRot: { value: new THREE.Vector2(cosR, sinR) },
    uSun: { value: new THREE.Vector3(0.2, 0.95, 0.1).normalize() }, uSigma: { value: new THREE.Vector3(...SIGMA) },
  };
  const cMat = new THREE.ShaderMaterial({ name: 'causticSplat', vertexShader: CAUS_VERT, fragmentShader: CAUS_FRAG, uniforms: cUniforms,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    depthTest: false, depthWrite: false, transparent: true });
  ctx.materials.register('causticSplat', cMat, ['fx']);
  const cPoints = new THREE.Points(cGeo, cMat); cPoints.frustumCulled = false;
  const cScene = new THREE.Scene(); cScene.add(cPoints);
  const cCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // group-local axes in world, to express the light in trough-local coords (floor shadow by the rim)
  const invGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
  floorUniforms.uTroughInv.value.copy(invGroup);
  const keyDir = new THREE.Vector3(), keyLocal = new THREE.Vector3(), skyRad = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  let keySource = 'none', lastBuild = -1, builds = 0, flatValue = 1, keyLux = 0;
  const center = new THREE.Vector3(TR.x, groundY + H * 0.6, TR.z);

  function updateLight() {
    const key = findKeyLight(ctx);
    estimateSkyRadiance(ctx, skyRad);
    // overcast zenith as a broad source: ~35 % of the horizontal sky irradiance arrives within ~30° of vertical
    const irr = ctx.modules.lights?.sky?.irradiance;
    const skyE = irr && irr.isColor ? (irr.r + irr.g + irr.b) / 3 * 0.35 : Math.PI * 0.35 * (skyRad.x + skyRad.y + skyRad.z) / 3;
    const keyE = key ? key.intensity * (key.color.r + key.color.g + key.color.b) / 3 : 0;
    if (key && keyE > skyE) {
      key.updateMatrixWorld(); key.target.updateMatrixWorld();
      tmpA.setFromMatrixPosition(key.matrixWorld); tmpB.setFromMatrixPosition(key.target.matrixWorld);
      keyDir.subVectors(tmpA, tmpB).normalize();
      if (keyDir.y < 0.03) keyDir.y = 0.03;
      keyDir.normalize();
      floorUniforms.uKeyE.value.set(key.color.r, key.color.g, key.color.b).multiplyScalar(key.intensity);
      cUniforms.uPointSize.value = 3; keySource = key.name || 'directional';
      keyLux = key.intensity;
    } else {
      // overcast: the bright zenith as a broad source (35 % of the sky's irradiance arrives within ~30° of vertical)
      keyDir.set(0.12, 1, 0.08).normalize();
      if (irr && irr.isColor) floorUniforms.uKeyE.value.set(irr.r, irr.g, irr.b).multiplyScalar(0.35);
      else floorUniforms.uKeyE.value.copy(skyRad).multiplyScalar(Math.PI * 0.35);
      if (key) floorUniforms.uKeyE.value.addScalar(keyE);
      cUniforms.uPointSize.value = 4; keySource = 'sky-zenith' + (key ? '+' + (key.name || 'dir') : '');
      keyLux = skyE + keyE;
    }
    cUniforms.uSun.value.copy(keyDir);
    keyLocal.copy(keyDir).transformDirection(invGroup);
    floorUniforms.uKeyDirL.value.copy(keyLocal);
    const cosI = keyDir.y, F = fresnelExact(cosI);
    const sinT = Math.sqrt(1 - cosI * cosI) / 1.333, cosT = Math.sqrt(1 - sinT * sinT), len = (waterLocalY - floorY) / cosT;
    flatValue = (1 - F) * Math.exp(-SIGMA[1] * len) * causScale;   // packets carry M² but land M² sparser: flat = (1 − F)·Beer per texel
    floorUniforms.uCausFlat.value = flatValue / causScale;
    wUniforms.uSkyRad.value.copy(skyRad); fUniforms.uSkyRad.value.copy(skyRad);
    if (irr && irr.isColor) wUniforms.uIrr.value.set(irr.r, irr.g, irr.b); else wUniforms.uIrr.value.copy(skyRad).multiplyScalar(Math.PI);
    if (ctx.diag === 'gray') { const v = wUniforms.uIrr.value, y = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z; v.set(y, y, y); }
    wUniforms.uCausFlat.value = flatValue / causScale;
    springWaterMat.uniforms.uTime.value = wUniforms.uTime.value; springWaterMat.uniforms.uRain.value = wUniforms.uRain.value;
  }

  function buildCaustics(t) {
    cUniforms.uTime.value = t; cUniforms.uRain.value = ctx.env.rain;
    const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(causRT);
    renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false);
    renderer.render(cScene, cCam);
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevAlpha);
    builds++;
  }
  // energy check for the flat case is done in check() by reading the map
  function readMap() {
    try {
      const n = mapW * mapH * 4;
      let max = 0, sum = 0;
      if (floatOK) {
        const buf = new Uint16Array(n);
        renderer.readRenderTargetPixels(causRT, 0, 0, mapW, mapH, buf);
        for (let i = 1; i < n; i += 4) { const v = halfToFloat(buf[i]); if (v > max) max = v; sum += v; }
      } else {
        const buf = new Uint8Array(n);
        renderer.readRenderTargetPixels(causRT, 0, 0, mapW, mapH, buf);
        for (let i = 1; i < n; i += 4) { const v = buf[i] / 255; if (v > max) max = v; sum += v; }
      }
      // ignore the outer ring of texels (rays launched from the margin can thin out there)
      return { max: max / flatValue, mean: sum / (mapW * mapH) / flatValue };
    } catch (e) { return { error: String(e && e.message || e) }; }
  }

  updateLight();
  buildCaustics(ctx.time.t);
  ctx.registerWarmup(() => { updateLight(); buildCaustics(ctx.time.t); });
  let lightTimer = 0;

  return {
    group,
    update(dt, t) {
      wUniforms.uTime.value = t; wUniforms.uRain.value = ctx.env.rain; fUniforms.uTime.value = t; jUniforms.uTime.value = t;
      // every frame (cheap: no traversal once lights.js exists). A dt-based timer never fires in frozen captures, and
      // the warm-up calls this before lights.js applies the new state: round 1's night trough kept the dusk light
      updateLight(); void lightTimer;
      const visible = ctx.inView(center.x, center.y, center.z);
      if (visible && (Math.abs(t - lastBuild) >= 1 / 15 || lastBuild < 0)) { buildCaustics(t); lastBuild = t; }
    },
    check() {
      const m = readMap();
      const v = ctx.layout.views.trough;
      const cam = ctx.camera.clone(); cam.position.set(...v.pos); cam.fov = v.fov; cam.updateProjectionMatrix(); cam.lookAt(...v.target); cam.updateMatrixWorld();
      const inViewTrough = ctx.inView(center.x, center.y, center.z, cam);
      const lightReaches = keyLocal.y > 0.05 && keyLux > 0;
      const ok = !m.error && m.max > 1.3 && Math.abs(m.mean - 1) < 0.15;   // focus lines ≥ 30 % over flat, energy conserved
      // spout: falls toward the trough; its end and the jet's landing point inside the inner rim in plan; a stream
      // mesh joins the lip to the water surface
      const spoutSlope = -(outletW.y - fromW.y) / Math.hypot(outletW.x - fromW.x, outletW.z - fromW.z);
      const toL = (w) => new THREE.Vector3(w.x, w.y, w.z).applyMatrix4(invGroup);
      const oL = toL(outletW), pL = toL(pourW);
      const inRim = (q, m2) => Math.abs(q.x) < halfX - m2 && Math.abs(q.z) < halfZ - m2;
      const jp = jetGeo.attributes.position;
      let yMin = Infinity; for (let i = 0; i < jp.count; i++) yMin = Math.min(yMin, jp.getY(i));
      const jetTop = new THREE.Vector3(jp.getX(0), jp.getY(0), jp.getZ(0));
      const streamOk = jet.visible && jp.count > 0 && yMin <= waterW + 0.01 && jetTop.distanceTo(outletW) < 0.06;
      return {
        invariants: [
          { name: 'troughInView', ok: inViewTrough, value: 'trough' },
          { name: 'causticsVisible', ok, value: m.max !== undefined ? +m.max.toFixed(2) : m.error },
          { name: 'spoutSlope', ok: spoutSlope > 0.01, value: +(spoutSlope * 100).toFixed(2) + ' %' },
          { name: 'spoutEndInsideRim', ok: inRim(oL, 0) && inRim(pL, 0.02), value: { outletLocal: [+oL.x.toFixed(3), +oL.z.toFixed(3)], pourLocal: [+pL.x.toFixed(3), +pL.z.toFixed(3)], inner: [+halfX.toFixed(3), +halfZ.toFixed(3)] } },
          { name: 'spoutStream', ok: streamOk, value: { fromLipM: +jetTop.distanceTo(outletW).toFixed(3), lowestY: +yMin.toFixed(3), waterY: +waterW.toFixed(3) } },
        ],
        info: {
          caustic: { map: [mapW, mapH], float: floatOK, builds, maxRatio: m.max, meanRatio: m.mean, keySource, keyIlluminance: +keyLux.toFixed(3), lightReaches, pointSize: cUniforms.uPointSize.value },
          pour: [+pourW.x.toFixed(3), +pourW.y.toFixed(3), +pourW.z.toFixed(3)], jetFallS: +tLand.toFixed(3), groundY: +groundY.toFixed(3),
        },
      };
    },
    dispose() {
      ctx.scene.remove(group, flume, jet);
      causRT.dispose(); [wallGeo, baseGeo, floorGeo, waterGeo, chanGeo, postGeo, jetGeo, cGeo, ...springGeos].forEach((x) => x.dispose());
      [stoneMat, rimMat, innerMat, floorMat, waterMat, springWaterMat, woodMat, flowMat, jetMat, cMat, bandMat].forEach((x) => x.dispose());
      [rimTex, bandAlpha].forEach((x) => x.dispose());
    },
  };
}

function fresnelExact(cosI, n = 1.333) {
  const s = Math.sqrt(Math.max(0, 1 - cosI * cosI)) / n, cosT = Math.sqrt(Math.max(0, 1 - s * s));
  const rs = (cosI - n * cosT) / (cosI + n * cosT), rp = (cosT - n * cosI) / (cosT + n * cosI);
  return 0.5 * (rs * rs + rp * rp);
}

function halfToFloat(h) {
  const s = (h & 0x8000) >> 15, e = (h & 0x7c00) >> 10, f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

// merge non-indexed / indexed geometries with the same attributes (position, normal, uv), no groups
function mergeSimple(THREE, geos) {
  const ng = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = ['position', 'normal', 'uv'];
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = ng[0].attributes[n].itemSize, total = ng.reduce((s, g) => s + g.attributes[n].count, 0);
    const arr = new Float32Array(total * size); let o = 0;
    for (const g of ng) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
