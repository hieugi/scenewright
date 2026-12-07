// Creekside Forge: raymarched mossy granite boulder (B1 World). SCENE-BRIEF.md §2 "Boulder", §4, §5 (march counters).
// Two passes, both inside the boulder's bounding box:
// 1. March (js/world/boulder-shader.js) at ctx.quality.marchScale of the current target's resolution (0.5 on light), into
//    a half-float MRT: world normal, ray distance past the box entry, AO × ground contact, soft sun visibility.
//    It runs from the composite mesh's onBeforeRender, so every camera that draws the scene (main view, a water
//    reflection, a transmission pass) gets its own march, once per camera per frame.
// 2. Composite at full resolution: a back-faced box with a patched MeshStandardMaterial. It upsamples the G-buffer
//    (4 taps, depth-aware, 50 % coverage silhouette), rebuilds the hit point from the full-resolution ray, writes
//    gl_FragDepth (reeds, props, terrain and water occlude it correctly and it occludes them), and is lit by the
//    scene's own lights, environment, fog, tone mapping and output colour space (stock lights chunk, with the hit point
//    as geometry position and the sun visibility applied to the first directional light). Granite speckle, lichen,
//    moss (top and the shaded inland side, never at the water line), rain wetness and the micro bump are evaluated
//    per full-resolution pixel from the world position, faded by pixel footprint (no sparkle).
// Light direction for the soft shadow: the directional light three.js puts first (shadow casters first), read every
// frame from the scene; fallback when there is none: FALLBACK_SUN below (a low dusk sky over the creek, from +z+x).
// ?diag=march: a third pass writes the five counter bits per march pixel into an RGBA8 target (no tone mapping, no
// colour conversion); check() reads it back into __check().info.march = { view, nonFiniteDist, exhaustedNear,
// exhaustedHole, overshoot, nonFiniteShade, pixels } (march-resolution pixels). Counter self-tests:
// ?b1march=nan forces a NaN at step 7 (nonFiniteDist must fire), ?b1march=k2 uses step factor 2 (overshoot must fire).
// Views boulderKnob0 / boulderKnobMax carry knob 0 / 1: displacement (grain + pits) amplitude 0 / 0.05 m (default 0.022).
import { SDF_GLSL, MARCH_VERT, marchFrag } from './world/boulder-shader.js';

export const FALLBACK_SUN = [0.35, 0.42, 0.84];
const DISP_DEFAULT = 0.028, DISP_MAX = 0.05;

const COMPOSITE_DECL = /* glsl */ `
uniform highp sampler2D uG0;
uniform highp sampler2D uG1;
uniform vec2 uScale;
uniform mat4 uProj;
uniform vec3 uC; uniform mat3 uRot; uniform float uR; uniform float uDisp; uniform float uLump; uniform float uFacet;
uniform vec3 uBMin; uniform vec3 uBMax; uniform float uNear;
uniform float uRainB; uniform float uClayB; uniform float uGrayB; uniform vec3 uMossDir; uniform float uWaterY; uniform vec4 uGround;
varying vec3 vBW;
${SDF_GLSL}
float bFbm(vec3 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 4; k++) { s += a * vnoise3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s / 0.9375; }
// 3D cellular grains (27 jittered feature points): x = hash id of the nearest cell, y = gap to the second nearest
vec2 bCell(vec3 x) {
  vec3 i = floor(x), f = x - i; float b1 = 9.0, b2 = 9.0, id = 0.0;
  for (int k = 0; k < 27; k++) {
    vec3 o = vec3(float(k % 3), float((k / 3) % 3), float(k / 9)) - 1.0, c = i + o;
    vec3 r = o + vec3(h31(c), h31(c + 19.1), h31(c + 41.7)) - f; float d = dot(r, r);
    if (d < b1) { b2 = b1; b1 = d; id = h31(c + 7.3); } else if (d < b2) b2 = d;
  }
  return vec2(id, sqrt(b2) - sqrt(b1));
}
vec3 bHitView; float bSunVis = 1.0; float bAO = 1.0; float bFogDepth = 0.0;
`;

const COMPOSITE_MAIN = /* glsl */ `
  // ---- upsample the march G-buffer (4 taps, depth-aware) ----
  vec3 bRd = normalize(vBW - cameraPosition);
  vec2 bTb = boxHit(cameraPosition, bRd, uBMin, uBMax);
  float bT0 = max(bTb.x, uNear);
  ivec2 bSize = textureSize(uG0, 0);
  vec2 bHc = gl_FragCoord.xy * uScale - 0.5;
  ivec2 bBase = ivec2(floor(bHc));
  vec2 bF = bHc - floor(bHc);
  vec4 bA0[4]; vec4 bA1[4]; float bW[4];
  float bTRef = 1e9;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    ivec2 tc = clamp(bBase + o, ivec2(0), bSize - 1);
    bA0[k] = texelFetch(uG0, tc, 0); bA1[k] = texelFetch(uG1, tc, 0);
    bW[k] = (o.x == 1 ? bF.x : 1.0 - bF.x) * (o.y == 1 ? bF.y : 1.0 - bF.y);
    if (bA1[k].z > 0.5) bTRef = min(bTRef, bA0[k].w);
  }
  vec4 bS0 = vec4(0.0); vec4 bS1 = vec4(0.0); float bCov = 0.0;
  for (int k = 0; k < 4; k++) {
    float w = bW[k] * step(0.5, bA1[k].z) * step(abs(bA0[k].w - bTRef), 0.03 + 0.01 * (bT0 + bTRef));
    bS0 += bA0[k] * w; bS1 += bA1[k] * w; bCov += w;
  }
  if (bTRef > 1e8) discard;                                    // no march hit in the 2×2 footprint
  bS0 /= max(bCov, 1e-4); bS1 /= max(bCov, 1e-4);
  bool bEdge = bCov < 0.999;
  if (bEdge) {
    // silhouette pixel: march this full-resolution ray a short way from just before the nearest hit (crisp edge)
    float tt = bT0 + max(bTRef - 0.2, 0.0), tEnd = bT0 + bTRef + 0.5, ee = 0.0006;
    bool hh = false;
    for (int i = 0; i < 48; i++) {
      float dd = mapD(cameraPosition + bRd * tt);
      ee = max(0.0007 * tt, 0.0006);
      if (dd < ee) { hh = true; break; }
      tt += max(dd * 0.45, 0.4 * ee);
      if (tt > tEnd) break;
    }
    if (!hh) discard;
    bS0.w = tt - bT0;
    bS0.xyz = calcNormal(cameraPosition + bRd * tt, max(0.0012 * uR, 0.0006 * tt));
    if (bCov < 1e-3) bS1 = vec4(1.0, 1.0, 1.0, 0.0);
  }
  // round 4: snap the hit to the surface along THIS full-resolution ray (a few damped sphere steps either way from the
  // interpolated half-resolution distance) and take the normal there: colour, bump and normal are all functions of
  // one surface point in the boulder's own frame, so the pattern stays attached to the rock when the camera turns.
  float bTh = bT0 + bS0.w;
  if (!bEdge) {
    float kk = 0.7 / (1.35 + 8.0 * uDisp);
    for (int i = 0; i < 5; i++) bTh += kk * mapD(cameraPosition + bRd * bTh);
    bS0.w = bTh - bT0;
    bS0.xyz = calcNormal(cameraPosition + bRd * bTh, max(0.0012 * uR, 0.0006 * bTh));
  }
  vec3 bP = cameraPosition + bRd * (bT0 + bS0.w);
  bHitView = (viewMatrix * vec4(bP, 1.0)).xyz;
  vec4 bClip = uProj * vec4(bHitView, 1.0);
  gl_FragDepth = clamp(bClip.z / bClip.w * 0.5 + 0.5, 0.0, 1.0);
  bFogDepth = -bHitView.z;
  vec3 bN = normalize(bS0.xyz);
  bAO = bS1.x; bSunVis = bS1.y;
  // ---- surface (full resolution, footprint-faded): granite minerals, pits, lichen, moss, wetness ----
  vec3 bq = toLocal(bP);
  float bFw = length(fwidth(bP));
  float bHw = bP.y - uWaterY;                                       // height above the creek surface
  float bGy = uGround.x * bP.x + uGround.y * bP.z + uGround.z;
  // granite = three minerals in interlocking grains (~1.2 cm, cells at 80 / m, warped so they are not cubes) plus pink
  // K-feldspar phenocrysts (3-5 cm). Linear albedo: plagioclase grey-white, K-feldspar pink, quartz glassy grey (darker,
  // smoother), biotite black flakes (shiny). Each scale fades to its mean before a cell is ~1.5 px (no sparkle).
  vec3 bWq = bq + 0.01 * (vec3(vnoise3(bq * 31.0), vnoise3(bq * 31.0 + 5.2), vnoise3(bq * 31.0 + 9.7)) - 0.5);
  float bFineG = 1.0 - smoothstep(0.25, 0.75, bFw * 100.0), bFineP = 1.0 - smoothstep(0.25, 0.75, bFw * 20.0);
  vec2 bC1 = bFineG > 0.0 ? bCell(bWq * 100.0) : vec2(0.5, 1.0);
  vec2 bC2 = bFineP > 0.0 ? bCell(bWq * vec3(20.0, 26.0, 20.0) + 3.0) : vec2(0.0, 1.0);
  float bG1 = bC1.x, bG2 = h31(vec3(bG1 * 91.0, 2.0, 5.0));
  // round 3 (materials critic: grain invisible at the boulder view): mean dry albedo 0.19 -> ~0.27 (granite 0.25-0.35)
  // round 4 (user: "reads as metal or ore"): a rough dielectric (F0 0.04 from metalness 0), body roughness 0.78-0.86, warm
  // grey mean ~0.29, low-contrast minerals; only rare tiny mica flakes (~3 % of grains, faded by footprint) go to 0.45.
  vec3 cPlag = vec3(0.35, 0.342, 0.328), cKfs = vec3(0.345, 0.295, 0.265), cQtz = vec3(0.245, 0.245, 0.248), cBio = vec3(0.075, 0.07, 0.066);
  vec3 bMean = cPlag * 0.38 + cKfs * 0.24 + cQtz * 0.28 + cBio * 0.1;
  // biotite: small dark flakes in the core of a grain (smaller than the felsic grains), else quartz
  bool bBio = bG1 < 0.13 && bC1.y > 0.2;
  vec3 bMin = bBio ? cBio : bG1 < 0.41 ? cQtz : bG1 < 0.79 ? cPlag : cKfs;
  float bMinR = bBio ? (bG2 > 0.72 ? 0.45 : 0.72) : bG1 < 0.41 ? 0.78 : 0.86;
  bMin *= 1.0 + 0.2 * (vnoise3(bq * 300.0) - 0.5) * (1.0 - smoothstep(0.3, 0.8, bFw * 300.0));
  vec3 bStone = mix(bMean, bMin * (0.88 + 0.24 * bG2), bFineG);
  float bRgh = mix(0.83, bMinR, bFineG);
  float bPhM = step(0.86, bC2.x) * smoothstep(0.0, 0.06, bC2.y) * bFineP;     // K-feldspar phenocrysts (2-5 cm)
  bStone = mix(bStone, cKfs * (0.95 + 0.12 * bG2), bPhM * 0.45);    // round 4: was 0.8 (copper-coloured blotches read as ore)
  bRgh = mix(bRgh, 0.84, bPhM);
  float bMott = vnoise3(bq * 1.7) * 0.6 + vnoise3(bq * 5.3) * 0.4;
  bStone *= 0.91 + 0.18 * bMott;
  // round 3: 2-5 cm mineral mottling (felsic-rich light clots, quartz / biotite-rich dark clots, a faint pink cast in the
  // light ones), kept at a footprint where single grains have faded to their mean: grain visible at the boulder view
  float bMidF = 1.0 - smoothstep(0.35, 0.9, bFw * 30.0);
  float bMid = (vnoise3(bWq * 26.0 + 11.0) * 0.6 + vnoise3(bWq * 52.0 + 2.0) * 0.4 - 0.5) * bMidF;
  bStone *= 1.0 + 0.22 * bMid;
  bStone *= mix(vec3(1.0), vec3(1.025, 0.995, 0.98), smoothstep(0.05, 0.25, bMid));
  float bStreak = vnoise3(vec3(bq.x * 7.0, bq.y * 0.6, bq.z * 7.0));   // dark rain streaks running down
  bStone *= 1.0 - 0.18 * smoothstep(0.55, 0.85, bStreak) * smoothstep(-0.2, 0.6, bq.y / uR);
  // pits (weathered-out grains, 2-5 cm) and grain relief: a height in metres, bumped into the normal below
  float bPitS = smoothstep(0.62, 0.86, vnoise3(bq * 22.0 + 7.0)) * (1.0 - smoothstep(0.3, 0.8, bFw * 22.0));
  float bPitL = smoothstep(0.6, 0.9, vnoise3(bq * 10.0 + 3.0)) * (1.0 - smoothstep(0.3, 0.8, bFw * 10.0));
  bStone *= 1.0 - 0.2 * max(bPitS, bPitL);                             // grit and shade collect in the pits
  float bLich = smoothstep(0.7, 0.76, vnoise3(bq * 6.0 + 4.0)) * smoothstep(-0.1, 0.4, bN.y + 0.3);
  bStone = mix(bStone, vec3(0.28, 0.29, 0.25), bLich * 0.6);
  // moss (recipe moss-on-limbs, as the bark moss of demo 11): cover by facing (tops by n.y, steep parts by the damp side
  // away from the sun), a torn rim, tongues running down the steep sides, bald patches; none near the water line or in
  // the soil splash. Cushion height = pads + tufts (tufts fade by footprint): colour by height, bumped normal.
  vec3 bDamp = normalize(uMossDir);
  float bSteep = 1.0 - smoothstep(0.25, 0.65, abs(bN.y));
  float bFace = mix(bN.y, 0.7 * dot(bN, bDamp), bSteep);
  float bRimN = bFbm(bP * 22.0) - 0.5;
  float bDrip = max(bFbm(bP * vec3(10.0, 1.2, 10.0)) - 0.45, 0.0) * bSteep;
  float bBald = smoothstep(0.55, 0.72, bFbm(bP * 1.7 + 4.0));
  float bKeep = smoothstep(0.12, 0.35, bHw) * smoothstep(0.05, 0.25, bP.y - bGy);
  float bRaw = bFace + 0.22 * bRimN + 0.4 * bDrip - 0.7 * bBald + 0.3 * (1.0 - bAO) - 0.06 - 1.2 * (1.0 - bKeep);
  // torn, fibrous rim: in the transition the cover is broken by the tufts, so tufts stand out past the edge
  float bTuftN = bFbm(bP * 38.0 + 7.0);
  // round 4: threshold 0.25 -> 0.32. With the hit point now on the surface (it sat in front of it before) the top reads
  // as the top and the moss covered nearly all of it; a little more granite shows on the shoulders.
  float bMoss = clamp((bRaw - 0.32) / 0.3 + (bTuftN - 0.5) * 1.2, 0.0, 1.0);
  bMoss = bMoss * bMoss * (3.0 - 2.0 * bMoss) * (1.0 - uClayB);
  bStone *= 1.0 - 0.2 * smoothstep(0.0, 0.3, bRaw) * (1.0 - bMoss);   // damp band on the stone around the moss
  float bMh = bMoss * (0.62 * bFbm(bP * 9.0) + 0.38 * mix(0.5, bTuftN, 1.0 - smoothstep(0.004, 0.014, bFw)));
  // brief palette: wet moss #4f5a3a (linear 0.078, 0.102, 0.042); dark matted base, warm yellow-green young tips
  vec3 bMossAlb = mix(vec3(0.026, 0.032, 0.012), vec3(0.08, 0.098, 0.03), smoothstep(0.12, 0.45, bMh));
  bMossAlb = mix(bMossAlb, vec3(0.15, 0.17, 0.045), smoothstep(0.42, 0.78, bMh) * (0.55 + 0.45 * max(bN.y, 0.0)));
  bMossAlb = mix(bMossAlb, vec3(0.11, 0.095, 0.05), smoothstep(0.7, 0.95, bFbm(bP * 2.1 + 9.0)) * 0.45);  // brown, older
  float bNdv = clamp(dot(bN, -bRd), 0.0, 1.0), bRim = 1.0 - bNdv;
  bMossAlb *= 1.0 + 0.7 * bRim * bRim * bRim;                                              // fuzzy edge sheen of the fronds
  // soil splash and the wet line at the bottom
  float bSplash = 1.0 - smoothstep(0.0, 0.3, bP.y - bGy);
  float bWetLine = 1.0 - smoothstep(0.02, 0.22, bHw);
  vec3 bAlb = mix(bStone, bMossAlb, bMoss);
  bAlb = mix(bAlb, bAlb * vec3(0.7, 0.62, 0.52), bSplash * (1.0 - bMoss) * 0.8);
  float bRough = mix(bRgh - 0.06 * bMott, 0.86, bMoss);
  float bWet = clamp(max(uRainB * mix(0.8, 0.55, bMoss), bWetLine), 0.0, 1.0);
  // wet granite: darker, a little less rough (0.55-0.65), never a mirror (round 4; was 0.44)
  bAlb *= mix(1.0, mix(0.72, 0.85, bMoss), bWet);
  bRough = mix(bRough, mix(max(bRgh - 0.22, 0.55), 0.7, bMoss), bWet);
  // round 4 (light critic: the boulder looks perched): a dark damp band where it goes into the soil (wicked-up water and
  // soil grime, ~15 cm with a wandering top edge), matched by the contact ring on the terrain (terrain.js)
  float bFoot = 1.0 - smoothstep(0.0, 0.1 + 0.08 * vnoise3(bq * 7.0), bP.y - bGy);
  bAlb *= 1.0 - 0.42 * bFoot;
  bRough = mix(bRough, max(bRough - 0.15, 0.55), bFoot);
  bAO *= 1.0 - 0.35 * bFoot;
  // stone bump: grain relief + pits as a height in metres (finite differences in the local frame), less under moss;
  // then the moss cushions bump the normal by screen derivatives of their height (up to 1.6 cm)
  float bGa = 0.0015 * (1.0 - smoothstep(0.3, 0.8, bFw * 34.0));
  vec3 bQ0 = bq;
  #define B_H(o) (bGa * vnoise3((bQ0 + o) * 34.0) - 0.004 * smoothstep(0.62, 0.86, vnoise3((bQ0 + o) * 22.0 + 7.0)) - 0.004 * smoothstep(0.62, 0.9, vnoise3((bQ0 + o) * 10.0 + 3.0)))
  float bE = 0.003, bH0 = B_H(vec3(0.0));
  vec3 bGrad = transpose(uRot) * (vec3(B_H(vec3(bE, 0.0, 0.0)) - bH0, B_H(vec3(0.0, bE, 0.0)) - bH0, B_H(vec3(0.0, 0.0, bE)) - bH0) / bE);
  bGrad *= (1.0 - bMoss) * (1.0 - smoothstep(0.3, 0.9, bFw * 10.0) * 0.5);
  bN = normalize(bN - (bGrad - bN * dot(bGrad, bN)));
  {
    float hM = bMh * bMoss * 0.02;            // × cover again: the cushion thins out toward its rim, no step
    vec3 sx = dFdx(bP), sy = dFdy(bP), r1 = cross(sy, bN), r2 = cross(bN, sx);
    float det = dot(sx, r1);
    vec3 gM = sign(det) * (dFdx(hM) * r1 + dFdy(hM) * r2);
    vec3 nM = abs(det) * bN - gM;
    if (dot(nM, nM) > 1e-20 && !bEdge) bN = normalize(nM);
  }
  if (uClayB > 0.5) { bAlb = vec3(0.45); bRough = 0.7; }
  if (uGrayB > 0.5) bAlb = vec3(dot(bAlb, vec3(0.2126, 0.7152, 0.0722)));   // ?diag=gray: luminance only
  diffuseColor.rgb = bAlb;
`;

export function create(ctx) {
  const { THREE, layout, scene, renderer } = ctx;
  const B = layout.boulder, T = layout.terrain, C = layout.creek;
  const center = new THREE.Vector3(B.x, B.y, B.z);
  const yaw = 0.55;
  const rot = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(-yaw));   // world → local
  const radii = [B.r * 1.22, B.r * 0.86, B.r * 1.0];
  const lumpK = 0.095;

  // ground plane under the boulder (least squares over the footprint) for the contact AO and the soil splash
  let sx = 0, sz = 0, sy = 0, sxx = 0, szz = 0, sxz = 0, sxy = 0, szy = 0, n = 0, gmin = Infinity;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const x = B.x + (i / 6) * radii[0] * 1.2, z = B.z + (j / 6) * radii[0] * 1.2, y = T.height(x, z);
    gmin = Math.min(gmin, y);
    sx += x; sz += z; sy += y; sxx += x * x; szz += z * z; sxz += x * z; sxy += x * y; szy += z * y; n++;
  }
  const M = new THREE.Matrix3().set(sxx, sxz, sx, sxz, szz, sz, sx, sz, n).invert();
  const g = new THREE.Vector3(sxy, szy, sy).applyMatrix3(M);
  const ground = new THREE.Vector4(g.x, g.y, g.z, 0);

  // bounding box (world AABB of the rotated ellipsoid + displacement), bottom just under the lowest ground
  const bound = lumpK * B.r * 1.175 + DISP_MAX * 2.2 + 0.05;
  const ext = Math.hypot(radii[0], radii[2]) * 0.98 + bound;
  const bmin = new THREE.Vector3(B.x - ext, Math.max(gmin - 0.2, B.y - radii[1] - bound), B.z - ext);
  const bmax = new THREE.Vector3(B.x + ext, B.y + radii[1] + bound, B.z + ext);
  const boxGeo = new THREE.BoxGeometry(bmax.x - bmin.x, bmax.y - bmin.y, bmax.z - bmin.z);
  boxGeo.translate((bmin.x + bmax.x) / 2, (bmin.y + bmax.y) / 2, (bmin.z + bmax.z) / 2);

  const view0 = layout.views[ctx.view];
  const knobDisp = (def) => (def && def.knob != null ? THREE.MathUtils.lerp(0, DISP_MAX, def.knob) : DISP_DEFAULT);
  const marchMode = ctx.params.get('b1march') || '';

  const shared = {
    uC: { value: center }, uRot: { value: rot }, uR: { value: B.r }, uDisp: { value: knobDisp(view0) }, uLump: { value: lumpK },
    uFacet: { value: 1 }, uBMin: { value: bmin }, uBMax: { value: bmax }, uNear: { value: 0.03 }, uGround: { value: ground },
  };
  const marchUniforms = {
    ...shared, uCam: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(...FALLBACK_SUN).normalize() },
    uStepK: { value: marchMode === 'k2' ? 4.0 : 0.85 }, uForceNaN: { value: marchMode === 'nan' ? 1 : 0 }, uWaterY: { value: C.waterY },
  };
  const marchMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: MARCH_VERT, fragmentShader: marchFrag(), uniforms: marchUniforms,
    side: THREE.BackSide, depthTest: false, depthWrite: false,
  });
  const diagMat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: MARCH_VERT, fragmentShader: marchFrag({ diag: true }), uniforms: marchUniforms,
    side: THREE.BackSide, depthTest: false, depthWrite: false,
  });
  const marchScene = new THREE.Scene();
  const marchBox = new THREE.Mesh(boxGeo, marchMat);
  marchBox.frustumCulled = false;
  marchScene.add(marchBox);

  // half-resolution targets, one per target size (main view, reflections...)
  const targets = new Map();
  const getTargets = (w, h) => {
    const key = `${w}x${h}`;
    let t = targets.get(key);
    if (!t) {
      const hw = Math.max(1, Math.round(w * (ctx.quality.marchScale || 0.5))), hh = Math.max(1, Math.round(h * (ctx.quality.marchScale || 0.5)));
      const g = new THREE.WebGLRenderTarget(hw, hh, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
      const d = ctx.diag === 'march' ? new THREE.WebGLRenderTarget(hw, hh, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }) : null;
      if (d) d.texture.colorSpace = THREE.NoColorSpace;
      t = { g, d, hw, hh, key: '' };
      if (targets.size > 4) { for (const v of targets.values()) { v.g.dispose(); v.d?.dispose(); } targets.clear(); }
      targets.set(key, t);
    }
    return t;
  };

  // ---- composite ---------------------------------------------------------------------------------------------------
  const compU = {
    ...shared, uG0: { value: null }, uG1: { value: null }, uScale: { value: new THREE.Vector2(0.5, 0.5) }, uProj: { value: new THREE.Matrix4() },
    uRainB: { value: ctx.env.rain }, uClayB: { value: ctx.clay ? 1 : 0 }, uGrayB: { value: ctx.diag === 'gray' ? 1 : 0 }, uMossDir: { value: new THREE.Vector3(-0.25, 0.1, -1).normalize() },
    uWaterY: { value: C.waterY },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, side: THREE.BackSide });
  mat.userData.keepInClay = true;      // the composite must keep its shader in ?clay=1 (it greys itself via uClayB)
  const patched = new Set();
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, compU);
    const rep = (src, a, b, tag) => { if (!src.includes(a)) { ctx.logError('boulder shader', `missing ${tag}`); return src; } patched.add(tag); return src.replace(a, b); };
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vBW;', 'v-common');
    sh.vertexShader = rep(sh.vertexShader, '#include <project_vertex>', '#include <project_vertex>\nvBW = (modelMatrix * vec4(transformed, 1.0)).xyz;', 'v-world');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>\n${COMPOSITE_DECL}`, 'f-common');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${COMPOSITE_MAIN}`, 'f-main');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = bRough;', 'f-rough');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mat3(viewMatrix) * bN);\nnonPerturbedNormal = normal;', 'f-normal');
    const lb = THREE.ShaderChunk.lights_fragment_begin
      .replace('vec3 geometryPosition = - vViewPosition;', 'vec3 geometryPosition = bHitView;')
      .replace('normalize( vViewPosition )', 'normalize( - bHitView )')
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ( UNROLLED_LOOP_INDEX == 0 ) ? bSunVis : 1.0;');
    if (lb.includes('bHitView') && lb.includes('bSunVis')) patched.add('f-lights-chunk'); else ctx.logError('boulder shader', 'lights chunk text changed');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_begin>', lb, 'f-lights');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= bAO;\nreflectedLight.indirectSpecular *= bAO;', 'f-ao');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replaceAll('vFogDepth', 'bFogDepth'), 'f-fog');
  };
  mat.customProgramCacheKey = () => 'b1-boulder-composite-v2';
  ctx.materials.register('boulder-granite-moss', mat, ['stone', 'granite', 'moss', 'raymarch']);

  const comp = new THREE.Mesh(boxGeo, mat);
  comp.name = 'boulder';
  comp.frustumCulled = true;
  comp.castShadow = false; comp.receiveShadow = false;
  scene.add(comp);
  ctx.claim('boulder', comp);

  // shadow caster: low-poly ellipsoid inside the surface (draws nothing in the colour pass)
  const shGeo = new THREE.IcosahedronGeometry(1, 3);
  shGeo.scale(radii[0] * 0.97, radii[1] * 0.97, radii[2] * 0.97);
  const shMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  shMat.userData.keepInClay = true;
  const shadowProxy = new THREE.Mesh(shGeo, shMat);
  shadowProxy.position.copy(center); shadowProxy.rotation.y = yaw;
  shadowProxy.castShadow = true; shadowProxy.receiveShadow = false; shadowProxy.name = 'boulderShadowProxy';
  shadowProxy.renderOrder = -1;
  shadowProxy.userData.solid = true;   // the solid used by cameraInsideGeometry / camera collision: the ellipsoid, not the AABB
  scene.add(shadowProxy);
  ctx.claim('boulder', shadowProxy);

  // ---- lights: the directional light three.js lists first (shadow casters first) ------------------------------------------------
  const sunDir = marchUniforms.uSun.value;
  const vA = new THREE.Vector3(), vB = new THREE.Vector3();
  let sunSource = 'fallback';
  function pickSun() {
    let best = null;
    scene.traverseVisible((o) => {
      if (!o.isDirectionalLight || o.intensity <= 0) return;
      if (!best || (o.castShadow && !best.castShadow)) best = o;
    });
    if (best) {
      best.updateMatrixWorld(); best.target.updateMatrixWorld();
      vA.setFromMatrixPosition(best.matrixWorld); vB.setFromMatrixPosition(best.target.matrixWorld);
      sunDir.copy(vA).sub(vB).normalize(); sunSource = best.name || best.userData.source || 'directional';
    } else { sunDir.set(...FALLBACK_SUN).normalize(); sunSource = 'fallback'; }
  }

  // ---- the march, from the composite's onBeforeRender ------------------------------------------------------------------------------
  const size2 = new THREE.Vector2(), clearCol = new THREE.Color();
  let marchCount = 0, lastMain = null;
  comp.onBeforeRender = (r, _scene, camera) => {
    const prevT = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    let w, h;
    if (prevT) { w = prevT.width; h = prevT.height; } else { r.getDrawingBufferSize(size2); w = size2.x; h = size2.y; }
    const t = getTargets(w, h);
    const key = `${ctx.time.frame}|${camera.matrixWorld.elements.join(',')}|${camera.projectionMatrix.elements[0]},${camera.projectionMatrix.elements[5]}`;
    compU.uG0.value = t.g.textures[0]; compU.uG1.value = t.g.textures[1];
    compU.uScale.value.set(t.hw / w, t.hh / h);
    compU.uProj.value.copy(camera.projectionMatrix);
    compU.uNear.value = camera.near;
    if (t.key === key) return;
    t.key = key;
    marchUniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    const ac = r.autoClear, cc = r.getClearColor(clearCol), ca = r.getClearAlpha();
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(t.g); r.clear(true, false, false);
    marchBox.material = marchMat;
    r.render(marchScene, camera);
    if (t.d && camera === ctx.camera) {
      r.setRenderTarget(t.d); r.clear(true, false, false);
      marchBox.material = diagMat;
      r.render(marchScene, camera);
      marchBox.material = marchMat;
      lastMain = t;
    }
    r.setClearColor(cc, ca);
    r.autoClear = ac;
    r.setRenderTarget(prevT, face, mip);
    marchCount++;
  };

  // knob from the view
  const offView = ctx.events.on('view', ({ def }) => { shared.uDisp.value = knobDisp(def); });
  ctx.events.on('camera:set', () => { shared.uDisp.value = DISP_DEFAULT; });

  // warm-up: compile the march (and diag) programs into the half-float target
  ctx.registerWarmup(() => {
    const prev = renderer.getRenderTarget();
    const t = getTargets(64, 36);
    renderer.setRenderTarget(t.g); renderer.compile(marchScene, ctx.camera);
    if (t.d) { marchBox.material = diagMat; renderer.setRenderTarget(t.d); renderer.compile(marchScene, ctx.camera); marchBox.material = marchMat; }
    renderer.setRenderTarget(prev);
  });

  // optional debug lights for B1's own captures before the light module exists (?b1light=1); tagged, never electric
  if (ctx.flag('b1light')) {
    const hemi = new THREE.HemisphereLight(0x9fb0c4, 0x3a3326, 1.2); hemi.userData.source = 'b1-debug-sky';
    const dl = new THREE.DirectionalLight(0xc8d2e0, 1.6); dl.position.set(B.x + 12, B.y + 14, B.z + 25); dl.target.position.copy(center);
    dl.userData.source = 'b1-debug-sky'; dl.castShadow = true; dl.shadow.mapSize.set(1024, 1024);
    Object.assign(dl.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 }); dl.shadow.camera.updateProjectionMatrix();
    scene.add(hemi, dl, dl.target);
  }

  let pickT = -1, mossLocked = false;
  /** counter self-test without a reload: 'nan' forces a NaN at step 7, 'k2' a step factor of 4 (overshoot), '' normal */
  function setMarchTest(mode = '') {
    marchUniforms.uForceNaN.value = mode === 'nan' ? 1 : 0;
    marchUniforms.uStepK.value = mode === 'k2' ? 4.0 : 0.85;
    testMode = mode;
  }
  let testMode = marchMode;
  return {
    mesh: comp,
    setMarchTest,
    update() {
      compU.uRainB.value = ctx.env.rain;
      if (ctx.time.frame !== pickT) { pickT = ctx.time.frame; pickSun(); }
      // moss grows on the side away from the scene's sun: fixed once from the first real directional light
      if (!mossLocked && sunSource !== 'fallback') { compU.uMossDir.value.set(-sunDir.x, 0.15, -sunDir.z).normalize(); mossLocked = true; }
    },
    check() {
      const out = {
        invariants: [{ name: 'boulderShaderPatched', ok: patched.size === 0 || patched.size === 10, value: patched.size }],
        info: { marches: marchCount, sun: sunSource, sunDir: sunDir.toArray().map((v) => +v.toFixed(3)), disp: shared.uDisp.value, marchScale: ctx.quality.marchScale, box: [bmin.toArray(), bmax.toArray()].map((a) => a.map((v) => +v.toFixed(2))) },
      };
      if (ctx.diag === 'march' && lastMain) {
        const px = new Uint8Array(lastMain.hw * lastMain.hh * 4);
        renderer.readRenderTargetPixels(lastMain.d, 0, 0, lastMain.hw, lastMain.hh, px);
        const names = ['nonFiniteDist', 'exhaustedNear', 'exhaustedHole', 'overshoot', 'nonFiniteShade'];
        const march = { view: ctx.view, knob: layout.views[ctx.view]?.knob ?? null, disp: shared.uDisp.value, size: [lastMain.hw, lastMain.hh], mode: testMode || 'normal' };
        names.forEach((nm) => { march[nm] = 0; });
        for (let j = 0; j < px.length; j += 4) { const f = px[j]; if (f) names.forEach((nm, i) => { if ((f >> i) & 1) march[nm]++; }); }
        out.march = march;
        const zero = names.every((nm) => march[nm] === 0);
        out.invariants.push({ name: 'marchCountersZero', ok: zero, value: names.map((nm) => march[nm]).join('/') });
      }
      return out;
    },
    dispose() {
      offView(); boxGeo.dispose(); shGeo.dispose(); mat.dispose(); marchMat.dispose(); diagMat.dispose(); shMat.dispose();
      for (const t of targets.values()) { t.g.dispose(); t.d?.dispose(); }
      scene.remove(comp, shadowProxy);
    },
  };
}
