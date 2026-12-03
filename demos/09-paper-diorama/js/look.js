// Paper look: one card material (atlas print + code-made fibre, wrap + shadow leak + back light, lit windows at night),
// the printed ground, and the post pass (tilt-shift lens, grade, ACES). scenewright-materials families-paper.md,
// scenewright-lighting shadows.md §13 + templates/stylized-look.js, scenewright-procedural lighting-post.md §10.
import * as THREE from 'three';
import { paperFibre } from './lib/paper.js';
import { TILT_SHIFT_COC_GLSL, IGN_GLSL } from './lib/stylized-look.js';

export const U = {               // shared uniforms, changed by day/night and diagnostics
  uFibre: { value: null }, uWrap: { value: 0.3 }, uLeak: { value: new THREE.Color(0.42, 0.24, 0.1) },
  uBack: { value: 0.3 }, uBackTint: { value: new THREE.Color(1.0, 0.72, 0.45) }, uNight: { value: 0 }, uClay: { value: 0 },
  uTime: { value: 0 },
  // round 8 (user: water reflects the hero, ducks and reeds): a half-res planar mirror of the reflectable layer, sampled by
  // the water prints through uReflMat (world -> mirror texture), strength uReflK (0 = off)
  uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflK: { value: 0 },
  // sight cut-out (camera.md §5): cards between the camera (A) and the hero's chest (B) are screen-door thinned
  // night (round 5, after papertrails' NIGHT_BASE): warm pools of light on the paper around lamps and lit cottages
  // (x, z, radius, strength; nearest 8), and a world-space fade of everything far from the hero into dark navy
  uPools: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uPoolK: { value: 0 },
  // round 7: the hero's lantern has its own light, centred on the lantern itself (xyz) every frame, strength w
  uLantern: { value: new THREE.Vector4(0, -99, 0, 0) },
  uFadeC: { value: new THREE.Vector2() }, uFade: { value: new THREE.Vector3(6.5, 13.0, 0) }, uFadeCol: { value: new THREE.Color(0.006, 0.01, 0.04) },
  uSightA: { value: new THREE.Vector3() }, uSightB: { value: new THREE.Vector3(0, -99, 0) }, uSightR: { value: 0.42 }, uSightOn: { value: 1 },
  // biome weights around the traveller (RGBA = farm, pine, snow, desert), a window of tiles re-centred as he walks
  uBiomeTex: { value: null }, uBiomeTex2: { value: null }, uBiomeOrigin: { value: new THREE.Vector2() }, uBiomeSize: { value: 1 },   // round 9: Tex2.rg = rainforest, spring
};

export function makeFibreTexture() {
  const { N, rgba } = paperFibre(256);
  const t = new THREE.DataTexture(rgba, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  U.uFibre.value = t; return t;
}

// --- shader patches (three r170 chunk text; warn with the reference section if a chunk changed) -------------------------
const LAMBERT_PARS = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
  `float nlRaw = dot( geometryNormal, directLight.direction );
	float dotNL = clamp( ( nlRaw + uWrap ) / ( 1.0 + uWrap ), 0.0, 1.0 );
	vec3 irradiance = dotNL * directLight.color;
	irradiance += clamp( ( -nlRaw + 0.1 ) / 1.1, 0.0, 1.0 ) * uBack * uBackTint * directLight.color;`);
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \]([^;]*?)\) : 1\.0;/,
  'directLight.color *= mix( uLeak, vec3( 1.0 ), ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]$1) : 1.0 );');
export const PATCH_OK = LAMBERT_PARS.includes('uWrap') && LIGHTS_BEGIN.includes('uLeak');
if (!PATCH_OK) console.warn('paper light patch did not apply (three chunk text changed): shadows fall back to black. See scenewright-lighting references/shadows.md §13 and procedural references/threejs.md §10.');

const HEAD = `uniform float uTime; uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflK; uniform vec4 uLantern; uniform vec4 uPools[12]; uniform float uPoolK; uniform vec2 uFadeC; uniform vec3 uFade, uFadeCol; uniform vec3 uSightA, uSightB; uniform float uSightR, uSightOn; uniform sampler2D uFibre; uniform float uWrap, uBack, uNight, uClay; uniform vec3 uLeak, uBackTint; uniform sampler2D uBiomeTex, uBiomeTex2; uniform vec2 uBiomeOrigin; uniform float uBiomeSize;`;

// Water prints (round 8, user: "the river's dashed centre line reads as a road; the original draws water as short pale
// strokes like small ripples flowing along the river"): sparse cream strokes in a frame that follows the channel in the
// tile's art space (straight N-S, bend N->E around the NE corner, ponds circling), advected along the flow. Cells repeat
// 4 times per river tile (mod n), so a stroke crossing a tile seam keeps its identity whichever way the next tile is
// rotated (after papertrails src/render/water.js, MIT: flow frame from the sockets, per-tile periodic pattern).
// code: 1 straight, 2 bend, 3 pond; the sign is the flow direction along the art axis (canonical per tile, world.js).
const WATER_GLSL = `
float wh(vec2 p){ return fract(sin(dot(p, vec2(41.37, 289.13))) * 43758.5453); }
float waterStrokes(vec2 a, float code, float t){
  float kind = abs(code), sg = code < 0.0 ? -1.0 : 1.0, s, c, L, n, spd;
  if (kind < 1.5) { s = a.y; c = a.x - 0.5; L = 1.0; n = 4.0; spd = 0.085; }
  else if (kind < 2.5) { vec2 v = a - vec2(1.0, 0.0); s = (3.14159265 - atan(v.y, v.x)) * 0.5; c = length(v) - 0.5; L = 0.7853982; n = 4.0; spd = 0.085; }
  else { vec2 v = a - 0.5; s = (atan(v.y, v.x) + 3.14159265) * 0.3; c = length(v) - 0.16; L = 1.8849556; n = 9.0; spd = 0.03; }
  if (sg < 0.0) { s = L - s; c = -c; }
  float P = L / n, Pc = 0.05, sa = s - t * spd, ci = floor(sa / P), fi = mod(ci, n), co = wh(vec2(fi, 3.3)) * Pc, cj = floor((c + co) / Pc);
  vec2 id = vec2(fi, cj + (kind > 2.5 ? 50.0 : 0.0));
  float h1 = wh(id), h2 = wh(id + 7.1), h3 = wh(id + 13.7), h4 = wh(id + 21.3), h5 = wh(id + 29.9);
  if (h1 > 0.5) return 0.0;                                                  // sparse: about half the cells carry a stroke
  float sc = (ci + 0.28 + 0.44 * h2) * P, cc = (cj + 0.3 + 0.4 * h3) * Pc - co, ls = P * (0.16 + 0.18 * h4);
  float ds = sa - sc, dc = c - cc - (h5 - 0.5) * 9.0 * ds * ds;              // a small arc, like a ripple seen from above
  float w = 0.006, aa = max(fwidth(c), 1e-4) * 1.2;
  float k = (1.0 - smoothstep(w - aa, w + aa, abs(dc))) * (1.0 - smoothstep(ls * 0.55, ls, abs(ds)));
  return k * clamp(w * 2.0 / aa, 0.0, 1.0);                                  // thinner than a pixel: fade, never sparkle
}`;

function patch(mat, { ground = false, noAO = false, decal = false } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aGlow; varying float vGlow; varying vec3 vPo; varying vec3 vNo; varying vec3 vWp; varying float vInstSign;
#ifdef CARD_BATCH
attribute vec4 aRect; attribute float aGlowI;
#endif
#ifdef CARD_DECAL
varying float vWaterK; varying vec4 vRect;
#endif`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#if defined( CARD_BATCH ) && defined( USE_MAP )
vMapUv = mix(aRect.xy, aRect.zw, uv);      // one unit card for every kind: the print comes from a per-instance atlas rect
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = aGlow; vPo = position; vNo = normal;
#if defined( CARD_BATCH ) && !defined( CARD_DECAL )
if (aGlow > -0.5) vGlow = max(aGlow, aGlowI);
#endif
#if defined( CARD_BATCH ) && !defined( CARD_DECAL ) && defined( USE_INSTANCING )
// round 9: the card-core copy (thickness) is offset in the unit card, so a giant 3 H tree showed a stock edge twice as
// thick as a common tree, reading as snow caps on its tiers; cap the thickness at a ~1.3-unit card's (families-paper.md §3)
if (aGlow < -0.5) { float kT = min(1.0, 1.3 / max(1e-3, length(instanceMatrix[1].xyz))); transformed.x += 0.014 * (1.0 - kT); if (position.y > 0.5) transformed.y -= 0.014 * (1.0 - kT); transformed.z *= kT; }
#endif
#ifdef CARD_DECAL
vWaterK = aGlowI; vRect = aRect;   // ground prints: aGlowI carries the water code (flow kind and direction)
#endif
#ifdef USE_INSTANCING
vInstSign = determinant(mat3(instanceMatrix)) < 0.0 ? -1.0 : 1.0;
vPo = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));   // fibre and foot AO in real units
#else
vInstSign = 1.0;
#endif`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvec4 wpx = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwpx = instanceMatrix * wpx;\n#endif\nvWp = (modelMatrix * wpx).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}\nvarying float vGlow; varying vec3 vPo; varying vec3 vNo; varying vec3 vWp; varying float vInstSign;
#ifdef CARD_DECAL
varying float vWaterK; varying vec4 vRect;
${WATER_GLSL}
#endif
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); float a=fract(sin(dot(i,vec2(127.1,311.7)))*43758.5), b=fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5), c=fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5), d=fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\nnormal *= vInstSign;   // mirrored instances (negative scale) flip the winding: undo the inverted face direction`)
      .replace('#include <lights_lambert_pars_fragment>', LAMBERT_PARS)
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
      .replace('#include <map_fragment>', `#include <map_fragment>
${ground ? '' : `{ // sight cut-out: pieces between the camera and the hero keep ~30 % of their pixels (screen-door, depth kept for the
  // lens; the shadow pass uses its own depth material, so shadows stay whole). Fades in over the cylinder's outer third.
  vec3 ab = uSightB - uSightA; float t = clamp(dot(vWp - uSightA, ab) / dot(ab, ab), 0.0, 1.0);
  float d = distance(vWp, uSightA + ab * t);
  float inside = uSightOn * (1.0 - smoothstep(uSightR * 0.66, uSightR, d)) * step(0.05, t) * (1.0 - smoothstep(0.86, 0.93, t));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (inside > 0.0 && n > mix(1.0, 0.3, inside)) discard; }`}
${ground ? `{ // printed ground: a cream page under torn sheets printed in the biome's colours (critics r3: read as paper, not grass)
  vec2 g = vWp.xz;
  vec4 bw = texture2D(uBiomeTex, (g - uBiomeOrigin) / uBiomeSize); vec2 bw2 = texture2D(uBiomeTex2, (g - uBiomeOrigin) / uBiomeSize).rg;   // round 9: + rainforest, spring
  float bwSum = max(1e-3, bw.r + bw.g + bw.b + bw.a + bw2.x + bw2.y); bw /= bwSum; bw2 /= bwSum;
  float m1 = vn(g*0.11)*0.7 + vn(g*0.29+3.1)*0.3;                          // round 6: larger, calmer mottle (critics r5: noisy ground)
  float m2 = vn(g*0.33+7.7)*0.7 + vn(g*1.1+1.3)*0.3;
  // per biome: page (under), sheet (torn layer on top), wash (patches on the sheet)
  // round 9: rainforest = deep humus page under dark moss-green sheets with teal-green washes; spring = a cream page under
  // fresh light-green sheets with soft rose washes (fallen blossom)
  vec3 pageC = bw.r*vec3(0.56,0.47,0.27) + bw.g*vec3(0.38,0.33,0.19) + bw.b*vec3(0.78,0.78,0.78) + bw.a*vec3(0.70,0.50,0.27) + bw2.x*vec3(0.30,0.25,0.13) + bw2.y*vec3(0.54,0.62,0.36);
  vec3 sheetC = bw.r*vec3(0.42,0.43,0.21) + bw.g*vec3(0.24,0.28,0.14) + bw.b*vec3(0.86,0.87,0.88) + bw.a*vec3(0.78,0.58,0.32) + bw2.x*vec3(0.16,0.26,0.11) + bw2.y*vec3(0.44,0.60,0.26);
  vec3 washC = bw.r*vec3(0.55,0.42,0.17) + bw.g*vec3(0.30,0.24,0.12) + bw.b*vec3(0.66,0.71,0.80) + bw.a*vec3(0.64,0.42,0.22) + bw2.x*vec3(0.12,0.22,0.16) + bw2.y*vec3(0.80,0.58,0.62);
  float tear = (vn(g*6.0)-0.5)*0.035 + (vn(g*17.0)-0.5)*0.012;               // torn edge wobble
  float L = m2 + tear, Ls = vn((g+vec2(0.045,-0.06))*0.33+7.7)*0.7 + vn((g+vec2(0.045,-0.06))*1.1+1.3)*0.3 + tear;
  float on = smoothstep(0.455, 0.462, L);                                    // the torn sheet covers the page where L > 0.46
  vec3 c = mix(pageC * (1.0 - 0.16 * smoothstep(0.455, 0.47, Ls) * (1.0 - on)), sheetC, on);   // drop shadow of the sheet on the page
  c = mix(c, washC, smoothstep(0.50, 0.60, m1) * 0.55 * on);
  float lip = on * (1.0 - smoothstep(0.0, 0.012, L - 0.458));                // pale torn fibre along the sheet's edge
  c = mix(c, vec3(0.9, 0.84, 0.7) * mix(1.0, 1.1, bw.b), lip * 0.85);
  float rimW = 1.0 - clamp(abs(m1 - 0.55) * 30.0, 0.0, 1.0); c *= 1.0 - 0.12 * rimW * on;   // pooled pigment
  float sp = smoothstep(0.9, 0.93, vn(g*1.6)) * 0.08; c *= 1.0 - sp * (1.0 - bw.b);   // round 6: fewer, softer pigment specks
  float rip = bw.a * smoothstep(0.6, 0.95, sin(g.x * 9.0 + g.y * 3.0 + vn(g*0.7)*6.0)) * 0.08; c *= 1.0 - rip;   // wind ripples in the sand
  c *= mix(1.0, mix(0.66, 0.5, bw.b), uNight);                            // round 6: dark page at night (kills the milky lavender lift; snow darker still)
  diffuseColor.rgb = c; }` : ''}
vec2 fuv = ${ground ? 'vWp.xz * 2.2' : 'abs(vNo.y) > 0.5 ? vPo.xz : (abs(vNo.x) > 0.5 ? vPo.zy : vPo.xy)'};
vec4 f1 = texture2D(uFibre, fuv * 0.8), f2 = texture2D(uFibre, fuv * 2.98 + 0.37);
float tooth = 0.5 * (f1.b + f2.b);
float fibreK = ${ground ? '1.0 - smoothstep(0.012, 0.05, length(fwidth(vWp.xz)))' : '1.0'};   // round 6: ground fibre shows up close, averages out far (no noisy blur)
diffuseColor.rgb *= 2.0 * mix(0.5, tooth, ${ground ? '0.6' : '0.8'} * fibreK) * mix(1.0, f1.a * 2.0, ${ground ? '0.08' : '0.2'} * fibreK);
float winMask = 0.0;
#ifdef USE_MAP
winMask = max(vGlow, 0.0) * (1.0 - smoothstep(0.03, 0.09, distance(sampledDiffuseColor.rgb, vec3(0.025, 0.04, 0.085))));
#endif
${ground ? '' : `if (vGlow < -0.5) diffuseColor.rgb = vec3(0.7, 0.62, 0.47) * mix(0.9, 1.05, tooth);            // round 6: card core seen at the cut, darker than the lit print (critics r5: glow rim read as stickers)
${noAO ? '' : 'diffuseColor.rgb *= mix(vec3(0.5, 0.36, 0.25), vec3(1.0), smoothstep(0.0, 0.1, vPo.y));'}                // warm contact AO at the foot (shadows.md §13; critics r3: stronger, warm)`}
float waterM = 0.0;
#if defined( CARD_DECAL ) && defined( USE_MAP )
if (abs(vWaterK) > 0.5) {                                                    // water prints: teal texels only (bank, foam, lily pads keep their print)
  waterM = smoothstep(0.03, 0.09, sampledDiffuseColor.g - sampledDiffuseColor.r) * smoothstep(0.0, 0.04, sampledDiffuseColor.b - sampledDiffuseColor.r) * (1.0 - smoothstep(0.55, 0.7, sampledDiffuseColor.g));
  vec2 art = vec2((vMapUv.x - vRect.x) / (vRect.z - vRect.x), 1.0 - (vMapUv.y - vRect.y) / (vRect.w - vRect.y));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0 / 0.5, 1.0 / 0.36, 1.0 / 0.25), waterM * 0.6);   // water keeps most of its teal (the foot AO is for cards)
  float st = waterStrokes(art, vWaterK, uTime) * waterM;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.74), st * 0.85); }
#endif
if (uClay > 0.5) diffuseColor.rgb = vec3(0.55);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef CARD_DECAL
if (uReflK > 0.0 && (waterM > 0.0 || uReflK > 1.5)) {                     // planar mirror of the reflectable layer, rippled
  vec4 rc = uReflMat * vec4(vWp + vec3(0.012 * sin(vWp.z * 23.0 + uTime * 2.1), 0.0, 0.008 * sin(vWp.x * 19.0 - uTime * 1.7)), 1.0);
  vec4 rf = texture2D(uRefl, rc.xy / rc.w); float ka = rf.a * waterM * min(uReflK, 1.0);
  if (uReflK > 1.5) { diffuseColor.rgb = vec3(0.0); totalEmissiveRadiance += rf.rgb * 2.0 + vec3(rf.a * 0.15, 0.0, 0.0); }   // ?diag=refl: the mirror alone
  diffuseColor.rgb *= 1.0 - 0.82 * ka; totalEmissiveRadiance += rf.rgb * ka * vec3(0.86, 0.94, 0.96); }   // water shows ~90 % of what stands above it, a little cooler
#endif
totalEmissiveRadiance += winMask * uNight * vec3(2.1, 1.12, 0.42);   // round 6: below clipping after ACES (critics r5: pure white panes)          // round 5: practicals carry the night (papertrails glow ×9 vs day)
{ float pool = 0.0;                                                          // warm light pooled on the paper around each source
  // round 6 (critics r5: "windows glow but cast almost no warm pools on the ground and walls"): nearest 12 sources,
  // each a pool of ~1.6-2.4 hero heights on the ground that also climbs the walls and cards near it (fading with height), not
  // the source itself (the first ~15 % of the radius); 12 exp() per fragment, night only (uPoolK = 0 by day)
  if (uPoolK > 0.001) for (int i = 0; i < 12; i++) { vec4 P = uPools[i]; if (P.z <= 0.0) continue;
    vec2 dv = vWp.xz - P.xy; float d = length(dv) / P.z;
    pool += P.w * exp(-d * d * 1.25) * exp(-vWp.y * 1.6) * smoothstep(0.08, 0.2, d); }
  // the hero's lantern (round 7, user: "the light centre must be the lantern in his hand"): a 3D falloff from the lantern's
  // world position, updated every frame, so it lights his side, the ground under the lantern and nearby cards
  if (uPoolK > 0.001 && uLantern.w > 0.0) { float dl = distance(vWp, uLantern.xyz) / 0.85; pool += uLantern.w * exp(-dl * dl * 1.4); }
  totalEmissiveRadiance += diffuseColor.rgb * min(pool, 1.8) * uPoolK * vec3(1.0, 0.56, 0.24); }`)
      .replace('#include <dithering_fragment>', `{ float fd = smoothstep(uFade.x, uFade.y, distance(vWp.xz, uFadeC));   // night: far page fades to the navy surround
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFadeCol, fd * uFade.z); }
#include <dithering_fragment>`);
  };
  mat.customProgramCacheKey = () => (ground ? 'paper-ground' : decal ? 'paper-card-decal' : mat.defines?.CARD_BATCH ? 'paper-card-batch' : noAO ? 'paper-card-noao' : 'paper-card');
  return mat;
}

export function makeCardMaterial(atlasTex, { batch = false, noAO = false, decal = false } = {}) {
  const m = new THREE.MeshLambertMaterial({ map: atlasTex, alphaTest: 0.5, side: THREE.DoubleSide });
  if (batch || decal) m.defines = decal ? { CARD_BATCH: '', CARD_DECAL: '' } : { CARD_BATCH: '' };
  return patch(m, { noAO, decal });   // noAO: floating bits (smoke, fireflies) have no foot to darken; decal: ground prints (water strokes)
}
/** Fireflies (round 8, user: "glowing dots that drift, no need to draw insects"): an additive soft dot per instance,
 *  brightness from the instance colour (blink), no lighting. */
export function makeGlowDotMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight },
    vertexShader: `varying vec2 vQ; varying vec3 vC; void main(){ vQ = position.xy * 2.0; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC; uniform float uNight;
void main(){ float r2 = dot(vQ, vQ); float g = exp(-r2 * 7.0) * 0.55 + exp(-r2 * 60.0) * 1.2; if (g < 0.004) discard;
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.45) * g * vC.r * 2.4 * uNight, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
/** Round 9b (user: "the snow is grey like ash", "petals look like leaves"): weather bits get their own unlit paper
 *  material. On the card material every 3-6 cm bit was all "foot", so the warm contact AO turned it brown-grey.
 *  Day: the print at full value, the back face a shade paler (a petal flipping shows both sides); night: a cool moonlit
 *  level plus the lantern's warm pool, never below a floor. `billboard`: snowflakes face the camera and spin in plane. */
export function makeBitMaterial(atlasTex, { billboard = false, floor = 0.5 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: atlasTex }, uNight: U.uNight, uLantern: U.uLantern, uTime: U.uTime, uFloor: { value: floor } },
    defines: billboard ? { BILLBOARD: '' } : {},
    vertexShader: `uniform float uTime; varying vec2 vUv; varying vec3 vC; varying vec3 vW;
void main(){ vUv = uv; vC = instanceColor;
#ifdef BILLBOARD
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float s = length(instanceMatrix[0].xyz), a = float(gl_InstanceID) * 1.7 + uTime * (0.6 + 0.5 * fract(float(gl_InstanceID) * 0.37)) * (mod(float(gl_InstanceID), 2.0) * 2.0 - 1.0);
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * s;
  vW = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; gl_Position = projectionMatrix * (c + vec4(q, 0.0, 0.0));
#else
  vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * modelViewMatrix * w;
#endif
}`,
    fragmentShader: `uniform sampler2D map; uniform float uNight, uFloor; uniform vec4 uLantern; varying vec2 vUv; varying vec3 vC; varying vec3 vW;
void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard;
  float back = gl_FrontFacing ? 1.0 : 0.86;
  vec3 day = vec3(0.98, 0.99, 1.03), night = mix(vec3(0.42, 0.47, 0.62), vec3(0.62, 0.66, 0.78), uFloor);
  vec3 lit = mix(day, night, uNight);
  float dl = distance(vW, uLantern.xyz) / 1.1; lit += uNight * uLantern.w * vec3(1.0, 0.72, 0.42) * exp(-dl * dl * 1.6);
  gl_FragColor = vec4(t.rgb * vC * lit * back, 1.0); }`,
    side: THREE.DoubleSide,
  });
}
/** Round 9b (user: "no raindrops visible"): rain as thin streaks a fixed ~1.6 px wide on screen, stretched along their
 *  fall (instance y axis = fall direction x length), semi-transparent pale blue-grey, softer at the top. */
export function makeRainMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uRes: { value: new THREE.Vector2(960, 540) }, uNight: U.uNight, uWidth: { value: 1.8 } },
    vertexShader: `uniform vec2 uRes; uniform float uWidth; varying vec2 vQ; varying float vA;
void main(){ vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, ax = instanceMatrix[1].xyz; vA = length(instanceMatrix[0].xyz); vQ = position.xy;
  vec4 a = projectionMatrix * modelViewMatrix * vec4(c - ax * 0.5, 1.0), b = projectionMatrix * modelViewMatrix * vec4(c + ax * 0.5, 1.0);
  vec2 d = normalize(b.xy / b.w - a.xy / a.w + 1e-6), n = vec2(-d.y, d.x);
  vec4 p = mix(a, b, position.y + 0.5); p.xy += n * position.x * uWidth * 2.0 / uRes * p.w; gl_Position = p; }`,
    fragmentShader: `uniform float uNight; varying vec2 vQ; varying float vA;
void main(){ float across = 1.0 - smoothstep(0.15, 0.5, abs(vQ.x)), along = smoothstep(-0.5, 0.2, vQ.y) * (1.0 - smoothstep(0.42, 0.5, vQ.y));
  float a = across * along * vA; if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(0.92, 0.96, 1.08), vec3(0.6, 0.68, 0.85), uNight), a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,   /* the strip's winding depends on the streak's screen direction */
  });
}
/** Round 9b (user: "the water doesn't react when drops hit"): rain splashes, one instanced quad each, age 0..1 and a kind
 *  per instance: kind 0 = a small expanding ring on water, kind 1 = a tiny crown of ticks on the ground. */
export function makeSplashMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight },
    vertexShader: `attribute vec2 aAK; varying vec2 vQ; varying vec2 vAK; void main(){ vQ = position.xz * 2.0; vAK = aAK; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uNight; varying vec2 vQ; varying vec2 vAK;
void main(){ float age = vAK.x, r = length(vQ), a;
  if (vAK.y < 0.5) { float rr = 0.25 + 0.7 * age, w = 0.07 + 0.08 * age; a = (1.0 - smoothstep(0.0, w, abs(r - rr))) * pow(1.0 - age, 1.3) * 1.3; }
  else { float ang = atan(vQ.y, vQ.x), tick = pow(max(0.0, cos(ang * 3.0)), 18.0), rr = 0.2 + 0.55 * age; a = tick * (1.0 - smoothstep(0.0, 0.18, abs(r - rr))) * (1.0 - age) * 1.4 + (1.0 - smoothstep(0.0, 0.18, r)) * (1.0 - smoothstep(0.0, 0.35, age)) * 0.8; }
  a = clamp(a, 0.0, 1.0); if (a < 0.02) discard;
  gl_FragColor = vec4(vec3(1.15, 1.2, 1.25) * (1.0 - 0.6 * uNight), a); }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
  });
}
/** Shadow-pass material for batched cards: the same per-instance atlas rect, so alpha-tested shadows keep their shape. */
export function makeBatchDepthMaterial(atlasTex) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlasTex, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRect;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = mix(aRect.xy, aRect.zw, uv);'); };
  m.customProgramCacheKey = () => 'paper-batch-depth';
  return m;
}
/** Ripple rings on water (lighting-post.md §12): an instanced quad per ring, drawn procedurally, age 0..1 per instance. */
export function makeRippleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight },
    vertexShader: `attribute float aAge; varying vec2 vQ; varying float vAge; void main(){ vQ = position.xz * 2.0; vAge = aAge; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vQ; varying float vAge; uniform float uNight;
void main(){ float r = length(vQ), w = 0.06 + 0.1 * vAge; float ring = smoothstep(1.0 - w, 1.0 - w * 0.5, r) * (1.0 - smoothstep(1.0 - w * 0.5, 1.0, r));
  float inner = smoothstep(0.55 - w, 0.55, r) * (1.0 - smoothstep(0.55, 0.55 + w, r)) * 0.5;
  float a = clamp((ring + inner) * pow(1.0 - vAge, 1.2) * 1.4, 0.0, 1.0); if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(1.25, 1.32, 1.22) * (1.0 - 0.75 * uNight), a); }`,   // pale foam, bright enough to survive the grade
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
}
/** Footprints pressed into snow (round 7): one oval sole + heel per instance, drawn procedurally, fading with age. */
export function makeFootprintMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight },
    vertexShader: `attribute float aAge; varying vec2 vQ; varying float vAge; void main(){ vQ = position.xz * 2.0; vAge = aAge; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vQ; varying float vAge; uniform float uNight;
void main(){ vec2 q = vQ; float sole = length(vec2(q.x / 0.42, (q.y + 0.18) / 0.62)), heel = length(vec2(q.x / 0.36, (q.y - 0.62) / 0.3));
  float m = max(1.0 - smoothstep(0.85, 1.0, sole), 1.0 - smoothstep(0.85, 1.0, heel)); float a = m * 0.55 * (1.0 - smoothstep(0.55, 1.0, vAge)); if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.5, 0.58, 0.72) * (1.0 - 0.7 * uNight), a); }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
}
export function makeGroundMaterial() { return patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), { ground: true }); }

// --- post: tilt-shift gather + grade + ACES (linear HDR in, sRGB out) -------------------------------------------------------
export function makePost(taps = 14) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.5 }, uFar: { value: 80 },
      uFocusY: { value: 0.47 }, uFocusDepth: { value: 10 }, uKDepth: { value: 2.2 }, uBand: { value: 0.09 }, uRamp: { value: 0.27 },   // round 5: narrower band, quicker falloff (critics r4)
      uMaxPx: { value: 15 }, uNearBoost: { value: 1.6 }, uMixDepth: { value: 0.8 }, uExposure: { value: 1.0 }, uDiagCoc: { value: 0 },
      uNight: U.uNight, uFrame: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tColor, tDepth; uniform vec2 uRes; uniform float uNear, uFar, uExposure, uDiagCoc, uNight, uFrame; uniform vec3 uTint;
${TILT_SHIFT_COC_GLSL}
${IGN_GLSL}
float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float cocAt(vec2 uv){ return tiltCoC(uv.y, viewZ(uv)) * (uRes.y / 1080.0); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  float c0 = cocAt(vUv);
  vec3 sum = texture2D(tColor, vUv).rgb; float wsum = 1.0;
  if (c0 > 0.6) {
    float rot = ign(gl_FragCoord.xy) * 6.2831853;   // round 7: a STATIC per-pixel rotation (was re-seeded every frame: without TAA the blur boiled, read as distant objects flickering)
    for (int i = 1; i <= ${taps}; i++) {
      float fi = float(i), r = sqrt(fi / float(${taps})) * c0, a = fi * 2.3999632 + rot;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uRes;
      float ci = cocAt(uv);
      float w = smoothstep(r - 1.0, r + 1.0, max(ci, 0.0) + 0.5);   // a tap counts if its own blur reaches the centre
      vec3 s = min(texture2D(tColor, uv).rgb, vec3(2.5)); w *= 1.0 + 0.25 * min(dot(s, vec3(0.3, 0.59, 0.11)), 2.5);   // round 7: softer highlight boost + clamp (a few bright taps made dotted, sparkling bokeh on far windows)
      sum += s * w; wsum += w;
    }
  }
  vec3 col = sum / wsum * uExposure;
  // grade: mild contrast about 0.42, saturation 0.96, warm whites by day (styles.md §4: detail in surfaces, not the grade)
  vec3 m = aces(col);
  float l = dot(m, vec3(0.2126, 0.7152, 0.0722));
  m = mix(vec3(l), m, mix(0.92, 0.7, uNight));                               // print saturation carries the look; night desaturates (papertrails 0.74)
  m = (m - 0.42) * 1.1 + 0.42;
  m *= mix(vec3(1.035, 1.0, 0.92) * uTint, vec3(0.95, 0.96, 1.05), uNight);    // round 6: night is not a blue filter (critics r5); the moon carries the cool, the grade barely tints    // warm white balance by day, per-biome tint (variants.md §12); moonlit blue at night
  m += mix(vec3(0.05, 0.028, 0.008), vec3(0.04, 0.034, 0.05), uNight) * pow(1.0 - l, 3.0);   // darks lifted toward the world's shadow colour (warm by day, near-black navy at night); the contrast pivot above pushes darks below 0, so the lift must exceed ~0.04 or night shadows clip to pure black
  vec2 q = vUv - 0.5; m *= 1.0 - (0.16 + 0.56 * uNight) * dot(q, q) * 2.0;
  m *= mix(1.0, 1.0 - 0.62 * smoothstep(0.25, 0.72, length(q * vec2(1.0, 1.25))), uNight);   // round 6: frame edges fall to ~0.1 at night (papertrails corner/centre 0.24)   // vignette: corners >= ~0.6 of the centre by day; at night the frame falls off into the dark (papertrails 0.1 -> 0.34 plus a navy surround)
  m = clamp(m, 0.0, 1.0);
  vec3 outc = toSrgb(m);
  outc += (ign(gl_FragCoord.xy * 1.7) - 0.5) / 255.0;                  // dither against banding (static, round 7)
  if (uDiagCoc > 0.5) { float s = tiltCoC(vUv.y, viewZ(vUv)) / uMaxPx; outc = vUv.y < uFocusY ? vec3(s, 0.0, 0.0) : vec3(0.0, s, 0.0); }
  gl_FragColor = vec4(outc, 1.0);
}`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { mat, scene, cam };
}
