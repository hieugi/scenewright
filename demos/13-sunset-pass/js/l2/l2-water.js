// Level 2 water edge (observed in the garden reference): near-black still water with mist (the atmo pass's height fog),
// reed and tall-grass clumps along the shore and round the island, thin poles far out in the fog, and the full moon
// seen only as its reflection (r2-B: the top-down camera sees no sky): a screen-space disc on the water, warm beige,
// dithered crater mottling, a soft halo, broken into slowly shimmering horizontal bands. A baked depth field gives the
// shoreline (a thin lit lip at the waterline, a darker band just off it), faint ripples and sparse glints. Warm lamps
// reflect as short vertical streaks from the pooled lights (R.lightPos / R.lightCol). jetty() and boat() build the
// wooden pieces of a landing (static soup, plank texels).
import * as THREE from 'three';
import { L, mixC, mulC, vnoise } from '../soup.js';
import { L2L } from './l2-texels.js';
import { R } from '../render.js';
import { SH } from '../look.js';
import { LAY, P2, toW, rngOf } from './l2-common.js';
import { shoreA } from './l2-ground.js';

const MOON = LAY.moon;
export const moonCentre = () => { const [x, z] = toW(MOON.a, MOON.b); return [x, LAY.water + MOON.lift * MOON.R, z]; };

const BAYER = `
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
// moon surface tone at disc coordinate q (|q| <= 1): 1 = bright highland, 0 = dark mare
float moonTone(vec2 q){
  float m = vn(q * 2.3 + 3.1) * 0.6 + vn(q * 5.1 - 1.7) * 0.4;
  float t = 1.0 - smoothstep(0.48, 0.7, m) * 0.55;                      // r1-B: softer maria
  // a few soft craters: darker floor, a lighter rim on the lower-right
  const vec3 CR[6] = vec3[6](vec3(-0.35, 0.3, 0.16), vec3(0.28, -0.22, 0.12), vec3(0.05, 0.52, 0.09), vec3(-0.5, -0.38, 0.11), vec3(0.55, 0.25, 0.08), vec3(-0.1, -0.6, 0.07));
  for (int i = 0; i < 6; i++) { vec2 d = q - CR[i].xy; float r = length(d) / CR[i].z; t -= 0.26 * (1.0 - smoothstep(0.6, 1.0, r)); t += 0.14 * smoothstep(0.75, 1.0, r) * (1.0 - smoothstep(1.0, 1.25, r)) * step(0.0, d.x - d.y); }
  return clamp(t * (1.0 - 0.22 * dot(q, q)), 0.0, 1.0);
}
`;

/**
 * Depth-below-water field for the shoreline (road space, 0.5 u cells, R = depth / 2 u): from W.heightAB (level 2: the
 * terrain lattice, island, courtyard) or, in the sandbox, from the land outline (vertical sides: depth grows with the
 * distance out from the shore so the lip and the dark band still have a width).
 */
function shoreField(W) {
  const y = LAY.water, cell = 0.5;
  let a0, a1, b0 = -44, b1 = 44, hAB;
  if (W.road && W.heightAB) {
    let lo = 1e9, hi = -1e9; for (let i = 0; i < W.road.N; i++) { lo = Math.min(lo, W.road.RA[i]); hi = Math.max(hi, W.road.RA[i]); }
    a0 = lo - 14; a1 = hi + 30; hAB = W.heightAB;
  } else {
    const Ld = LAY.land, Is = LAY.island; a0 = Ld.a0 - 12; a1 = 34; b0 = -30; b1 = 30;
    hAB = (a, b) => {
      if (a > Is.a0 && a < Is.a1 && b > Is.b0 && b < Is.b1) return Is.top;
      const inB = b > Ld.b0 && b < Ld.b1, out = Math.max(Ld.a0 - a, a - shoreA(Math.max(Ld.b0, Math.min(Ld.b1, b))), inB ? -1 : Math.min(Math.abs(b - Ld.b0), Math.abs(b - Ld.b1)));
      const isl = Math.max(Is.a0 - a, a - Is.a1, Is.b0 - b, b - Is.b1);
      const d = Math.min(Math.max(out, 0), Math.max(isl, 0));
      return d <= 0 ? 0 : y - Math.min(1.8, d * 1.3);
    };
  }
  const NA = Math.ceil((a1 - a0) / cell) + 1, NB = Math.ceil((b1 - b0) / cell) + 1, data = new Uint8Array(NA * NB * 4);
  for (let j = 0; j < NB; j++) for (let i = 0; i < NA; i++) {
    const d = y - hAB(a0 + i * cell, b0 + j * cell), k = (j * NA + i) * 4;
    data[k] = Math.max(0, Math.min(255, Math.round(d / 2 * 255))); data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, NA, NB, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  return { tex, r: new THREE.Vector4(a0 - cell / 2, b0 - cell / 2, NA * cell, NB * cell) };
}

// r2-B: the moon lives only in the water (the top-down camera sees no sky; a disc standing on the pond read as a
// half-sunk ball). Warm beige #d9cdb0 at 40–60 % over the water, 3 dithered values of crater mottling, a soft halo,
// broken into horizontal bands that shimmer slowly and thin out toward the camera, crossed by the mist strips.
const MOON_COL = 'vec3(0.693, 0.610, 0.434)', MOON_MARE = 'vec3(0.40, 0.355, 0.28)';

export function buildWater(group, S, W, plantFn) {
  const [mx, my, mz] = moonCentre(), y = LAY.water, SF = shoreField(W);
  // ---------------------------------------------------------------- water plane
  const g = new THREE.BufferGeometry(), A0 = -30, A1 = 52, B0 = -44, B1 = 44, c = [toW(A0, B0), toW(A1, B0), toW(A1, B1), toW(A0, B1)];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([c[0][0], y, c[0][1], c[2][0], y, c[2][1], c[1][0], y, c[1][1], c[0][0], y, c[0][1], c[3][0], y, c[3][1], c[2][0], y, c[2][1]]), 3));
  const wmat = new THREE.ShaderMaterial({
    uniforms: { uTime: SH.uTime, uMoon: { value: new THREE.Vector4(mx, my, mz, MOON.R) }, uLightPos: { value: R.lightPos }, uLightCol: { value: R.lightCol }, uDither: { value: R.ditherOfs }, uClay: SH.uClay,
      uShore: { value: SF.tex }, uShoreR: { value: SF.r }, uPond: { value: new THREE.Vector4(-1e4, 1e4, -1e4, 1e4) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `precision highp float;
varying vec3 vW; uniform float uTime; uniform vec4 uMoon; uniform vec3 uLightPos[${R.NL}]; uniform vec3 uLightCol[${R.NL}]; uniform vec2 uDither; uniform float uClay;
uniform sampler2D uShore; uniform vec4 uShoreR; uniform vec4 uPond;
${BAYER}
void main(){
  vec3 d = -normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));   // view ray direction (ortho: constant)
  vec3 r = vec3(d.x, -d.y, d.z);
  vec3 cR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), cU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float ra = -(vW.x + vW.z) * 0.70710678, rb = (vW.x - vW.z) * 0.70710678;          // road space (a up the screen, b right)
  // r4-B: white-noise threshold per screen texel (anchored by uDither), not an ordered 4×4 matrix: no screen-door grid
  float dither = h12(floor(gl_FragCoord.xy + uDither) * 0.913 + 17.0);
  // near-black blue-green still water (r2-B: darker and bluer than the moss, ΔE > 8): broad slow tone drift
  float w1 = vn(vec2(ra * 0.25 - uTime * 0.02, rb * 0.16)), w2 = vn(vec2(ra * 1.2 + uTime * 0.04, rb * 0.45));
  vec3 col = mix(vec3(0.0014, 0.0036, 0.0062), vec3(0.0024, 0.0058, 0.0088), w1) + vec3(0.0004, 0.001, 0.0014) * w2;
  // shoreline: depth below the surface from the baked field; a thin lighter lip at the waterline, then a darker band
  float dep = texture2D(uShore, (vec2(ra, rb) - uShoreR.xy) / uShoreR.zw).r * 2.0;
  float lip = 1.0 - smoothstep(0.03, 0.16, dep), band = smoothstep(0.1, 0.22, dep) * (1.0 - smoothstep(0.35, 0.9, dep));
  col *= 1.0 - 0.45 * band;
  // faint ripples: thin drifting contour lines in patches, denser near the shore; sparse twinkling glints
  float rp = vn(vec2(ra * 2.2 + uTime * 0.08, rb * 0.7 - uTime * 0.03)), rline = 1.0 - smoothstep(0.0, 0.035, abs(rp - 0.5));
  float rmask = smoothstep(0.45, 0.75, vn(vec2(ra * 0.18 + 2.0, rb * 0.18))) * 0.6 + 0.6 * (1.0 - smoothstep(0.3, 1.6, dep));
  col += vec3(0.003, 0.0065, 0.008) * rline * rmask * step(0.45, dither);
  vec2 gc = floor(vec2(ra, rb) * 9.0);
  float gl = step(0.995, h12(gc + floor(uTime * 0.6 + h12(gc * 0.37) * 7.0) * vec2(13.1, 7.7))) * smoothstep(0.15, 0.6, dep);
  // faint mist strips lying on the water: screen-horizontal bands (constant a), drifting slowly sideways
  float ms = smoothstep(0.62, 0.86, vn(vec2(ra * 0.6 + 7.0, rb * 0.09 - uTime * 0.03))) * smoothstep(0.3, 0.7, vn(vec2(ra * 0.3, rb * 0.22 + uTime * 0.02)));
  // moon reflection: a disc in screen space centred on the mirror image of the moon sphere (uMoon) on the water
  // (= W.moon on level 2), clipped softly to the pond (uPond: a0, a1, b0, b1 in road space)
  vec3 T = uMoon.xyz - r * ((uMoon.y - vW.y) / max(r.y, 0.05)); T.y = vW.y;
  vec3 dv = vW - T;
  float inPond = smoothstep(0.0, 0.8, min(min(ra - uPond.x, uPond.y - ra), min(rb - uPond.z, uPond.w - rb)));
  // r3-B: a reflection, not an emblem: a tall column (half 0.4R × 0.78R) of thin wavering horizontal fragments that
  // scatter, shorten and thin out toward the camera; no outline, soft ends, peak ~34 %, slow shimmer
  float HW = uMoon.w * 0.4, HH = uMoon.w * 0.78;
  vec2 q = vec2(dot(dv, cR), dot(dv, cU));                                          // world units, +y = up the screen
  float down = clamp((HH - q.y) / (2.0 * HH), 0.0, 1.0);                            // 0 at the far (top) end
  float rowF = q.y / 0.11, row = floor(rowF), hr = h12(vec2(row, 3.1)), hr2 = h12(vec2(row, 8.7));
  float sh = (vn(vec2(row * 0.37, uTime * 0.3)) - 0.5) * HW * (0.15 + 0.7 * down) + (vn(vec2(row * 1.9, 3.0 + uTime * 0.7)) - 0.5) * 0.08;
  float xr = q.x + sh, yy = clamp(q.y / HH, -1.0, 1.0);
  float ext = HW * pow(max(0.0, 1.0 - yy * yy), 0.35) * (0.6 + 0.55 * hr) * (1.0 - 0.35 * down);
  float inside = 1.0 - smoothstep(ext * 0.55, ext, abs(xr));
  float frag = smoothstep(0.28 + 0.34 * down, 0.52 + 0.3 * down, vn(vec2(xr * (1.6 + 3.2 * down) + row * 7.3 + uTime * 0.2, row * 1.3)));
  float fill = mix(0.9, 0.38, down) * (0.75 + 0.5 * hr2), inRow = 1.0 - smoothstep(fill - 0.18, fill, fract(rowF));
  float vE = smoothstep(HH, HH * 0.72, q.y) * smoothstep(-HH, -HH * 0.55, q.y);
  float m = inside * frag * inRow * vE, md = mix(m, step(dither + 0.02, m * 1.15), 0.35);
  vec3 mc = mix(${MOON_MARE}, ${MOON_COL}, 0.55 + 0.45 * vn(vec2(xr * 4.0, row * 0.9)));
  col = mix(col, mc, 0.34 * mix(1.0, 0.35, down) * md * (1.0 - 0.6 * ms) * inPond);
  float hq = length(vec2(q.x / (HW * 1.7), q.y / (HH * 1.2)));
  col += ${MOON_COL} * 0.02 * (1.0 - smoothstep(0.25, 1.0, hq)) * inPond * (0.6 + 0.4 * ms);   // faint glow, the mist catching it
  float glintM = m * inPond;
  // warm lamp reflections: broken vertical streaks (screen-horizontal narrow, along the view long), and the lamps' warm
  // lift on the water round them (teal-warm only near the lights)
  vec3 Lw = vec3(0.0);
  for (int i = 0; i < ${R.NL}; i++) {
    vec3 lv3 = uLightPos[i] - vW; Lw += uLightCol[i] / (dot(lv3, lv3) + 1.5);
    float tt = dot(lv3, r); if (tt <= 0.0) continue;
    vec3 off = lv3 - r * tt; float ob = dot(off, cR), ov = length(off - cR * ob);
    float wav = (vn(vec2(floor(ra * 9.0) * 0.7, uTime * 0.4)) - 0.5) * 0.12;
    float k = exp(-(ob + wav) * (ob + wav) * 26.0) * exp(-ov * ov * 0.9);
    col += uLightCol[i] * 0.55 * k * (0.3 + 0.7 * step(0.42, vn(vec2(floor(ra * 9.0) * 1.7 + ob * 3.0, uTime * 0.3)))) * (1.0 - 0.6 * ms);
    glintM += k * 3.0;
  }
  col += Lw * 0.012;
  float lw = dot(Lw, vec3(0.33));
  col += (vec3(0.006, 0.012, 0.013) + vec3(0.05, 0.035, 0.02) * lw) * lip;          // the lit wet line at the edge
  col += vec3(0.05, 0.055, 0.05) * gl * (0.35 + 1.5 * glintM + 6.0 * lw) * (1.0 - ms);   // glints, brighter in moon and lamp light
  col += vec3(0.0025, 0.005, 0.006) * ms;                                           // the strips themselves, faintly lit
  if (uClay > 0.5) col = vec3(0.05);
  gl_FragColor = vec4(col, 1.0);
}`,
  });
  const water = new THREE.Mesh(g, wmat); water.name = 'l2water'; water.frustumCulled = false; group.add(water);
  // W.pond (level 2) is set after this call: read it when drawing
  water.onBeforeRender = () => { const p = W && W.pond; if (p) wmat.uniforms.uPond.value.set(p.a0, p.a1, p.b0, p.b1); };
  // the moon disc mesh is gone (r2-B): `moon` is returned as a stub so older callers keep working
  const moon = { name: 'l2moon', visible: false, isStub: true };

  // ---------------------------------------------------------------- reeds and tall grass at the shore and round the island
  const rng = rngOf(601);
  for (let k = 0; k < 16; k++) {                                                    // clusters along the right-hand shore
    const b = 2 + k * 1.15 + rng() * 0.6, sa = shoreA(b);
    const m = 2 + Math.floor(rng() * 4);
    for (let j = 0; j < m; j++) {
      const inWater = rng() < 0.6, a = inWater ? sa + 0.25 + rng() * 1.6 : sa - 0.2 - rng() * 0.7, bb = b + (rng() - 0.5) * 0.9, [x, z] = toW(a, bb);
      plantFn(rng() < 0.45 ? 'reed' : 'tallgrass', x, inWater ? y : 0, z, rng() * TAU, (inWater ? 1.0 : 0.85) * (0.8 + 0.4 * rng()));
    }
  }
  const I = LAY.island;
  for (let k = 0; k < 30; k++) {                                                    // in the water round the island and further out
    const a = 6 + rng() * 22, b = -24 + rng() * 26;
    if (a > I.a0 - 0.6 && a < I.a1 + 0.6 && b > I.b0 - 0.6 && b < I.b1 + 0.6) continue;
    if (a < shoreA(b) + 0.4 || (b > LAY.stairs.b0 - 1 && b < LAY.stairs.b1 + 1 && a < I.a0)) continue;
    const m = 2 + Math.floor(rng() * 3);
    for (let j = 0; j < m; j++) { const [x, z] = toW(a + (rng() - 0.5) * 0.8, b + (rng() - 0.5) * 0.8); plantFn(rng() < 0.3 ? 'reed' : 'tallgrass', x, y, z, rng() * TAU, 0.9 + 0.5 * rng()); }
  }
  // ---------------------------------------------------------------- thin poles far out in the fog (old mooring posts)
  const poles = [[15, 4.5, 3.2], [16.5, 6.2, 2.4], [18.5, 2.4, 3.8], [21, 7.8, 2.9], [23.5, 4.0, 4.4], [25, -1.5, 3.6], [24, -9, 3.0], [27, -13, 4.2], [20, 19, 3.4], [22.5, 17.2, 2.6]];
  for (const [a, b, h] of poles) {
    if (Math.abs(b - MOON.b) < MOON.R * 1.6 && a > MOON.a - MOON.R * 2.5) continue;   // r2-B: no pole across the reflection
    const [x, z] = toW(a, b), lean = (rng() - 0.5) * 0.12;
    S.box(0.09, h, 0.09, x, y + h / 2 - 0.3, z, mixC(P2.pole, P2.earthD, rng() * 0.5), { l: L.wood, r: [lean, 0, lean * 0.7], jit: 0.05 });
    if (rng() < 0.4) { const [x2, z2] = toW(a, b + 1.3); S.seg([x, y + h * 0.7, z], [x2, y + h * 0.62, z2], 0.03, 0.03, P2.pole, { n: 4, l: L.wood }); }
  }
  void vnoise; void mz; void my;
  return { water, moon };
}
const TAU = Math.PI * 2;

/**
 * Wooden jetty along a road-space polyline pts [[a, b], ...]: deck planks across the run (plank texels, per-plank tone,
 * a few missing or sagging), two stringers under the deck, round posts at both edges every ~1.6 u down into the water,
 * an iron mooring ring and a coil of rope at the end. o: { w (1.6), y (deck top, 0.12), seed, posts (true), W } (with
 * o.W the deck edges become rail-free obstacles only where o.rails is true; the deck itself stays walkable: the
 * caller's heightAt must return o.y over it). Returns { posts: [[x, z], ...] }.
 */
export function jetty(S, pts, o = {}) {
  const w = o.w || 1.6, yT = o.y === undefined ? 0.12 : o.y, rng = rngOf(o.seed || 631), posts = [], y = LAY.water, q = (yaw) => [0, yaw, 0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], len = Math.hypot(a1 - a0, b1 - b0); if (len < 1e-3) continue;
    const ta = (a1 - a0) / len, tb = (b1 - b0) / len, [wx, wz] = toW(ta, tb), yaw = Math.atan2(wx, wz);
    for (let t = 0.12; t < len; t += 0.3) {                                        // planks across the run
      if (rng() < 0.03) continue;                                                  // a missing plank
      const [x, z] = toW(a0 + ta * t, b0 + tb * t), sag = rng() < 0.08 ? 0.03 : 0;
      S.box(w * (0.94 + 0.08 * rng()), 0.07, 0.27, x, yT - 0.035 - sag, z, mixC(P2.wood, P2.woodD, 0.15 + 0.6 * rng()), { l: L2L.plank, r: [(rng() - 0.5) * 0.04, yaw + Math.PI / 2 + (rng() - 0.5) * 0.05, 0], jit: 0.04 });
    }
    for (const s of [-1, 1]) {                                                     // stringers
      const [x, z] = toW((a0 + a1) / 2 - tb * s * w * 0.36, (b0 + b1) / 2 + ta * s * w * 0.36);
      S.box(0.12, 0.14, len, x, yT - 0.14, z, mulC(P2.woodD, 0.7), { l: L.wood, r: q(yaw), jit: 0.02 });
    }
    if (o.posts !== false) for (let t = 0; t <= len + 1e-3; t += Math.max(1.2, len / Math.max(1, Math.round(len / 1.6)))) for (const s of [-1, 1]) {
      const pa = a0 + ta * t - tb * s * (w / 2 + 0.02), pb = b0 + tb * t + ta * s * (w / 2 + 0.02), [x, z] = toW(pa, pb), h = yT - y + 0.9 + 0.25 * rng();
      S.cyl(0.09, h, x, y - 0.6 + h / 2 + 0.3, z, mixC(P2.woodD, P2.barkD, rng()), { n: 6, l: L.wood, rt: 0.9 });
      S.cyl(0.1, 0.05, x, y - 0.6 + h + 0.32, z, mixC(P2.wood, P2.woodD, 0.3), { n: 6, l: L.wood });   // lighter cut top
      posts.push([x, z]);
    }
  }
  // end: an iron ring on the last post and a coil of rope on the deck
  const [ae, be] = pts[pts.length - 1], [ap, bp] = pts[pts.length - 2] || [ae - 1, be], l = Math.hypot(ae - ap, be - bp) || 1;
  { const [x, z] = toW(ae - (ae - ap) / l * 0.5, be - (be - bp) / l * 0.5); S.cyl(0.2, 0.08, x, yT + 0.04, z, C_ROPE, { n: 8, l: L.cloth, rt: 0.8 }); S.cyl(0.13, 0.1, x, yT + 0.06, z, mulC(C_ROPE, 0.8), { n: 8, l: L.cloth }); }
  return { posts };
}
const C_ROPE = [0.42, 0.33, 0.2];

/**
 * Small rowing boat on the water at world (x, z), heading `yaw` (local +z = bow): a tapered plank hull (three strakes a
 * side, darker toward the waterline), a lighter gunwale, two thwarts, a pair of oars resting inside, an optional lantern
 * on a short pole at the stern (o.lamp, returns its light source). o: { len (2.6), beam (1.0), seed, lamp }.
 */
export function boat(S, x, z, yaw, o = {}) {
  const len = o.len || 2.6, beam = o.beam || 1.0, y = LAY.water, rng = rngOf(o.seed || 641), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const P = (u, v, h) => [x + sy * v + cy * u, y + h, z + cy * v - sy * u];        // u across (+ = starboard), v along (+ = bow)
  const half = (v) => beam / 2 * Math.sqrt(Math.max(0, 1 - Math.pow(v / (len / 2), 2))) * (v > 0 ? 1 : 0.85 + 0.15 * (1 + v / (len / 2)));
  const nV = 8, strakes = [[-0.12, 0.02], [0.02, 0.14], [0.14, 0.26]];
  for (let k = 0; k < nV; k++) {
    const v0 = -len / 2 + k * len / nV, v1 = v0 + len / nV;
    strakes.forEach(([h0, h1], si) => {
      const c = si === 2 ? mixC(P2.boatPaint, P2.boatL, 0.25 * rng()) : mixC(P2.boatD, P2.boat, 0.3 + si * 0.4 + 0.1 * rng()), sh0 = 0.8 + si * 0.1, sh1 = sh0 + 0.1;
      for (const s of [-1, 1]) {
        const A = [...P(s * half(v0) * sh0, v0, h0), c], B = [...P(s * half(v1) * sh0, v1, h0), c], Cc = [...P(s * half(v1) * sh1, v1, h1), c], D = [...P(s * half(v0) * sh1, v0, h1), c];
        if (s > 0) S.quad(A, B, Cc, D, null, L2L.plank, 0.85); else S.quad(B, A, D, Cc, null, L2L.plank, 0.85);
      }
    });
    const fl = mulC(P2.woodD, 0.6), A = [...P(-half(v0) * 0.75, v0, -0.06), fl], B = [...P(half(v0) * 0.75, v0, -0.06), fl], Cc = [...P(half(v1) * 0.75, v1, -0.06), fl], D = [...P(-half(v1) * 0.75, v1, -0.06), fl];
    S.quad(A, B, Cc, D, null, L2L.plank, 0.9);                                     // floor boards (dark, inside)
  }
  const gw = mixC(P2.wood, P2.goldT, 0.15);
  for (const s of [-1, 1]) for (let k = 0; k < nV; k++) {                           // gunwale
    const v0 = -len / 2 + k * len / nV, v1 = v0 + len / nV, p0 = P(s * half(v0), v0, 0.29), p1 = P(s * half(v1), v1, 0.29);
    S.seg(p0, p1, 0.035, 0.035, gw, { n: 4, l: L.wood, jit: 0 });
  }
  for (const v of [-0.35, 0.3]) { const [px, , pz] = P(0, v * len / 2, 0.18); S.box(half(v * len / 2) * 1.7, 0.05, 0.2, px, y + 0.18, pz, P2.wood, { l: L2L.plank, r: [0, yaw, 0], jit: 0.03 }); }
  for (const s of [-1, 1]) S.seg(P(s * 0.16, -len * 0.38, 0.12), P(s * 0.1, len * 0.3, 0.22), 0.025, 0.025, mixC(P2.wood, P2.woodD, 0.4), { n: 4, l: L.wood, jit: 0 });   // oars
  if (o.lamp) {
    const base = P(0, -len / 2 + 0.25, 0.2); S.box(0.05, 0.9, 0.05, base[0], base[1] + 0.45, base[2], P2.iron, { l: L.metal, jit: 0 });
    S.box(0.18, 0.22, 0.18, base[0], base[1] + 1.0, base[2], P2.lampHot, { emis: 0.6, jit: 0 });
    return { x: base[0], y: base[1] + 1.0, z: base[2], color: 0xffb060, intensity: 3.2, range: 5.5, flicker: 1, kind: 'lamp' };
  }
  return null;
}

/**
 * Boat wood (r2-B, for A's ferry and rowing boat): weathered dark planks, tarred near the waterline, a faded blue-grey
 * painted top strake, a lighter worn gunwale. boatWood(k, t) → linear colour: k = 0 waterline … 1 gunwale, t = 0..1 tone
 * jitter; use with layer BOAT_WOOD.layer (plank texels) and BOAT_WOOD.rough.
 */
export const BOAT_WOOD = { layer: L2L.plank, rough: 0.85 };
export function boatWood(k, t = 0.5) {
  if (k > 0.85) return mixC(P2.boatL, P2.wood, 0.3 * t);                          // worn gunwale
  if (k > 0.6) return mixC(P2.boatPaint, P2.boatL, 0.3 * t);                       // faded painted strake
  return mixC(mixC(P2.boatD, mulC(P2.barkD, 0.7), smooth01(0.3 - k) * 0.8), P2.boat, 0.25 + 0.5 * k + 0.15 * (t - 0.5));
}
const smooth01 = (x) => { const t = Math.max(0, Math.min(1, x / 0.3)); return t * t * (3 - 2 * t); };

/**
 * r3-B: reflections of the plants standing in the water (reeds, tall grass): the same template geometry, each vertex
 * mirrored in the water plane and laid onto it where an ortho camera sees the mirror image (shifted toward the camera by
 * height / tan(pitch)), a slow sideways wobble, dark green-teal fading with height, alpha-blended just above the water
 * (land in front still hides it; the alpha channel is left alone). One InstancedMesh per kind. list: [{x, y, z, ry, s}].
 */
const _rm = new THREE.Matrix4(), _rq = new THREE.Quaternion(), _rp = new THREE.Vector3(), _rs = new THREE.Vector3(), _re = new THREE.Euler();
export function reflectPlants(group, name, geometry, list, o = {}) {
  if (!list.length) return null;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SH.uTime, uWater: { value: LAY.water }, uCol: { value: new THREE.Vector3(...(o.col || [0.02, 0.042, 0.034])) }, uClay: SH.uClay, uDither: { value: R.ditherOfs } },
    vertexShader: `uniform float uTime; uniform float uWater; varying float vH;
void main(){
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float h = max(0.0, w.y - uWater);
  vec3 d = -normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
  vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec2 sh = -d.xz * h / max(0.05, -d.y);
  vec3 p = vec3(w.x + sh.x, uWater + 0.012, w.z + sh.y) + cr * sin(h * 7.0 + uTime * 1.2 + w.x * 1.7 + w.z) * 0.035 * h;
  vH = h; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `precision highp float; varying float vH; uniform vec3 uCol; uniform float uClay; uniform vec2 uDither;
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main(){
  float a = 0.6 * (1.0 - smoothstep(0.15, 1.5, vH));
  float hn = fract(sin(dot(floor(gl_FragCoord.xy + uDither), vec2(12.9898, 78.233))) * 43758.5453);
  if (a < hn * 0.6 || uClay > 0.5) discard;                                        // noise fade toward the tips (no ordered grid)
  gl_FragColor = vec4(uCol, 0.75);
}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const m = new THREE.InstancedMesh(geometry, mat, list.length);
  list.forEach((it, i) => {
    _rq.setFromEuler(_re.set(0, it.ry || 0, 0)); const s = it.s === undefined ? 1 : it.s;
    if (Array.isArray(s)) _rs.set(s[0], s[1], s[2]); else _rs.set(s, s, s);
    m.setMatrixAt(i, _rm.compose(_rp.set(it.x, it.y, it.z), _rq, _rs));
  });
  m.instanceMatrix.needsUpdate = true; m.name = 'refl:' + name; m.frustumCulled = false; m.castShadow = false; m.renderOrder = 1;
  group.add(m);
  return m;
}
