// Look: palette, texel-art layers in one DataArrayTexture, and the few materials of the whole game.
//   MAT.world  — every static mesh (terrain chunks, props): per-vertex colour + aSurf (layer, rough, sway, emissive)
//   MAT.inst   — instanced part batches (hero, monsters, debris, pickups): + per-instance colour and aFlash;
//                writes alpha 0 so the post chain never blurs characters (tilt-shift mask)
//   MAT.water  — the stream: deep teal by depth (vertex colour r), bank foam, falls (g), capped sky, sparse warm glints
// scenewright-materials recipes/texel-art-textures.md; stylized point-light falloff from scenewright-lighting rigs.md §5.
import * as THREE from 'three';
import { makeTexelLayers, toThree } from './lib/texel-textures.js';
import { C } from './soup.js';
import { G } from './state.js';
import { withL2Layers } from './l2/l2-texels.js';

// Palette anchors from SCENE-BRIEF.md §3 (sRGB hex) plus derived tones. Linear [r,g,b] for vertex colours.
export const HEX = {
  skyTop: 0x6f8fc4, horizon: 0xf2c99a, sun: 0xffd8a8, fill: 0x4a5a8a, road: 0xb39a78, grass: 0x7f9a4e, pine: 0x3f5a3a,
  stone: 0x8e8a94, cloak: 0xc8483a, gold: 0xe8b04a,
};
export const COL = {
  road: C(0xb39a78), roadD: C(0x8f7a5c), roadL: C(0xc9b18c), flag: C(0xa59a8c), flagD: C(0x7f776c),
  grass: C(0x7f9a4e), grassD: C(0x60783a), grassL: C(0x9db45c), grassDry: C(0xb0a35a), ochre: C(0xb89a58), meadow: C(0x8ea350),
  pine: C(0x3f5a3a), pineL: C(0x557447), pineD: C(0x2d4230), birch: C(0x7f9e48), birchL: C(0xa3b85a), birchBark: C(0xe4ddcc), bark: C(0x5a4636),
  stone: C(0x8e8a94), stoneL: C(0xaaa5ad), stoneD: C(0x6a6672), cliff: C(0x857c8c), cliffD: C(0x645b70), cliffL: C(0xa49aa2), violet: C(0x7a7090),
  earth: C(0x8a6a4a), earthD: C(0x5e4634), strataA: C(0x9a7656), strataB: C(0x7a5c48), strataC: C(0xb08c64),
  wood: C(0x8a6440), woodD: C(0x5c4230), woodL: C(0xab8458), rope: C(0xb09a6a),
  roof: C(0x5a6278), roofD: C(0x434a5e), lantern: C(0xffc070), red: C(0xc8483a), redD: C(0x8e2e26),
  gold: C(0xe8b04a), cloth: C(0xd8c8a8), clothB: C(0x4a6aa0), skin: C(0xe0b090), hair: C(0x3a2a24), leather: C(0x6a4a34),
  steel: C(0xb4bcc8), steelD: C(0x6c7482), iron: C(0x4a4e58), black: C(0x0b0d14), white: C(0xf0ece4),
  flowerY: C(0xf0d060), flowerW: C(0xf4efe6), flowerP: C(0xd890c0), flowerB: C(0x90a8e8), flowerR: C(0xe06a4a),
  water: C(0x3f6f7a), waterL: C(0x8fc0c0), slime: C(0x78b85a), slimeD: C(0x3f7a3a), moss: C(0x6a8a40),
  // terrain only (worldmesh.js): three macro grass tones, about 15 % less saturated and warmer than grass/grassL
  gA: C(0x66773f), gB: C(0x84914c), gC: C(0x969c57), gTuftD: C(0x5e6c3a), gTuftL: C(0x98a05a),
  // cliff strata: warm sandstone greys, violet only in the darkest band; sunlit lip
  clA: C(0x9a8676), clB: C(0x85726a), clC: C(0xae977f), clD: C(0x766670), clLip: C(0xc9a676),
};

export const SH = {
  uTime: { value: 0 }, uTexA: { value: null }, uTexH: { value: null }, uBump: { value: 0.055 }, uWind: { value: 1 },
  uClay: { value: 0 }, uSkyCol: { value: new THREE.Color(HEX.horizon) },
};
export const MAT = {};

// Stylized falloff: objects touching a light don't burn white (breaks physical units on purpose, scenewright-lighting rigs.md §5).
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace('max( pow( lightDistance, decayExponent ), 0.01 )', '( pow( lightDistance, decayExponent ) + 1.6 )');
// Fade the sun's shadow out over the last 4 % of its box (render.js fits the box to the view): a box edge never reads as a
// hard bright line (first occurrence = getShadow; the point-light variant is left alone).
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('return mix( 1.0, shadow, shadowIntensity );',
  'return mix( 1.0, shadow, shadowIntensity * smoothstep( 0.0, 0.04, min( min( shadowCoord.x, 1.0 - shadowCoord.x ), min( shadowCoord.y, 1.0 - shadowCoord.y ) ) ) );');
// Skip the BRDF for pooled lights that are off (intensity 0 → colour 0 → not visible).
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.split('RE_Direct( directLight,').join('if ( directLight.visible ) RE_Direct( directLight,');

function litMaterial(kind) {
  // 'plant' (level 2): the world material on InstancedMesh, wind phase from the instance position
  const inst = kind === 'inst', water = kind === 'water', plant = kind === 'plant', world = kind === 'world' || plant;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });   // water: r = depth, g = falls
  mat.customProgramCacheKey = () => 'sp13-' + kind;
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uTexA', 'uTexH', 'uBump', 'uWind', 'uClay', 'uSkyCol']) sh.uniforms[k] = SH[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aSurf; varying vec4 vSurf; varying vec2 vTuv; varying vec3 vWpos; uniform float uTime; uniform float uWind;
${inst ? 'attribute float aFlash; varying float vFlash;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSurf = aSurf; vTuv = uv;
${inst ? 'vFlash = aFlash;' : ''}
${world ? `if (aSurf.z > 0.0) {
  ${plant ? `vec3 swp = position;
#ifdef USE_INSTANCING
  swp = (instanceMatrix * vec4(position, 1.0)).xyz;
#endif
  float ph = uTime * 1.5 + swp.x * 0.9 + swp.z * 0.7;` : 'float ph = uTime * 1.5 + position.x * 0.9 + position.z * 0.7;'}
  float g = sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.4;
  transformed.x += g * 0.07 * aSurf.z * uWind; transformed.z += cos(ph * 0.8) * 0.05 * aSurf.z * uWind; transformed.y += sin(ph * 1.9) * 0.015 * aSurf.z * uWind;
}` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
#endif
  vWpos = (modelMatrix * wp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uTexA; uniform sampler2DArray uTexH; uniform float uBump; uniform float uTime; uniform float uClay; uniform vec3 uSkyCol;
varying vec4 vSurf; varying vec2 vTuv; varying vec3 vWpos;
${inst ? 'varying float vFlash;' : ''}
vec3 spBump(vec3 P, vec3 N, float dBx, float dBy, float sc) {
  vec3 dPdx = dFdx(P), dPdy = dFdy(P);
  vec3 R1 = cross(dPdy, N), R2 = cross(N, dPdx);
  float det = dot(dPdx, R1);
  vec3 grad = sign(det) * (dBx * R1 + dBy * R2);
  return normalize(abs(det) * N - sc * grad);
}
float spH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float spN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(spH(i), spH(i + vec2(1.0, 0.0)), f.x), mix(spH(i + vec2(0.0, 1.0)), spH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float spL = floor(vSurf.x + 0.5);
${water ? `vec4 spT = vec4(0.5);
float ra = -(vWpos.x + vWpos.z) * 0.70710678, rb = (vWpos.x - vWpos.z) * 0.70710678, dep = vColor.r, fall = vColor.g;
float wf = uTime * (0.35 + 2.2 * fall);
float w1 = spN(vec2(ra * 0.7, rb * 0.22 - wf * 0.5)), w2 = spN(vec2(ra * 2.1 + 3.0, rb * 0.55 - wf * 1.1 + vWpos.y * 1.5));
float jit = (spH(floor(vec2(ra, rb) * 6.0)) - 0.5) * 0.05 + (w1 - 0.5) * 0.07;
float foam = 1.0 - smoothstep(0.05, 0.12, dep + jit);                       // 1–2 texel foam / wet line at the banks
vec3 deepC = vec3(0.008, 0.08, 0.085), shallowC = vec3(0.03, 0.155, 0.12);   // lit, these land near #2e6a74 deep teal; greener shallows
vec3 wc = mix(shallowC, deepC, smoothstep(0.08, 0.7, dep)) * (0.9 + 0.2 * w1);
wc += vec3(0.05, 0.09, 0.09) * smoothstep(0.7, 0.78, w2) * (1.0 - fall);    // thin flow streaks
if (fall > 0.0) {
  // falls as pixel art: coverage in 3 steps, streak columns (0.25 u) running down the flow at their own speeds with
  // white heads, square foam blocks churning at the foot where the sheet meets the pool
  float fq = floor(fall * 3.0 + 0.5) / 3.0, flowC = rb - vWpos.y;          // flowC grows down the cascade and the edge sheet
  float colI = floor(ra * 4.0), hc = spH(vec2(colI, 3.0));
  float stv = fract(flowC * 0.45 - uTime * (0.9 + 0.7 * hc) + hc * 5.0);
  vec3 fc = mix(vec3(0.2, 0.38, 0.42), vec3(0.5, 0.68, 0.7), step(0.45, stv));
  fc = mix(fc, vec3(0.8, 0.86, 0.86), step(0.88, stv));
  float blk = spH(floor(vec2(ra * 5.0, flowC * 3.0 - uTime * 4.0)));
  fc = mix(fc, vec3(0.8, 0.86, 0.86), step(0.55, blk) * step(fq, 0.7));
  wc = mix(wc, fc, max(fq, step(0.55, blk) * step(0.01, fall)));
}
float glint = step(0.93, spN(vec2(ra * 5.0 - uTime * 0.3, rb * 1.6 + uTime * 0.5))) * step(0.5, w1) * (1.0 - foam) * (1.0 - fall);
diffuseColor.rgb = mix(wc, vec3(0.78, 0.82, 0.8), foam * 0.85);` : `vec4 spT = texture(uTexA, vec3(vTuv, spL));
// r3b: mip bias −1 keeps texels crisp where they are minified (ground in depth, cliffs), like the cobbles; the soft
// dirt and rock layers get 35 % more contrast so their texels read at the same crispness
if (spL < 1.5) spT = texture(uTexA, vec3(vTuv, spL), -1.0);
if (spL < 1.5) spT.rgb = 0.5 + (spT.rgb - 0.5) * 1.35;
diffuseColor.rgb *= spT.rgb * 2.0;`}
if (uClay > 0.5) diffuseColor.rgb = vec3(0.42);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(vSurf.y * (1.15 - 0.3 * spT.a), 0.045, 1.0);
${water ? 'roughnessFactor = 0.6;' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${water ? `{ float h0 = spN(vec2(vWpos.x * 0.6 + uTime * 0.4, vWpos.z * 0.6 - uTime * 0.3)) + 0.5 * spN(vec2(vWpos.x * 1.3 - uTime * 0.5, vWpos.z * 1.1 + uTime * 0.2));
  normal = spBump(-vViewPosition, normal, dFdx(h0), dFdy(h0), 0.08); }` : `{
  float h0 = texture(uTexH, vec3(vTuv, spL)).a;
  vec2 cdx = dFdx(vTuv), cdy = dFdy(vTuv);
  float hx = texture(uTexH, vec3(vTuv + cdx, spL)).a - h0, hy = texture(uTexH, vec3(vTuv + cdy, spL)).a - h0;
  normal = spBump(-vViewPosition, normal, hx, hy, uBump);
}`}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vSurf.w * 6.0 * (1.0 - uClay);
${inst ? 'totalEmissiveRadiance += vec3(1.0, 0.92, 0.8) * vFlash * 1.6;' : ''}`)
      .replace('#include <opaque_fragment>', `${water ? `outgoingLight += vec3(0.16, 0.27, 0.55) * min(0.3, 0.04 + 0.1 * w2 * w2) * (1.0 - foam) * (1.0 - fall);   // sky, Fresnel-weak at this pitch, capped at 0.3
outgoingLight += vec3(1.6, 0.95, 0.45) * glint;                                                                   // warm sun glints` : ''}
#include <opaque_fragment>
${inst ? 'gl_FragColor.a = 0.0; // character mask for the tilt-shift pass' : ''}`);
  };
  return mat;
}

export function initLook(opts = {}) {
  // level 2 (?map=sandbox2) appends its own texel layers (l2/l2-texels.js); level 1 keeps the 11 base layers
  const base = makeTexelLayers({ seed: 13 }), tex = toThree(THREE, opts.l2 ? withL2Layers(base) : base);
  SH.uTexA.value = tex.albedo; SH.uTexH.value = tex.height;
  SH.uClay.value = G.flags.clay ? 1 : 0;
  MAT.world = litMaterial('world');
  MAT.inst = litMaterial('inst');
  MAT.water = litMaterial('water');
  if (opts.l2) MAT.plant = litMaterial('plant');
  // Geometry carries aSurf; instanced parts also carry aFlash (PartBatch adds it).
  return MAT;
}
