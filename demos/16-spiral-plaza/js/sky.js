// Spiral Plaza: time of day. One ramp per quantity (sky zenith / peach band / horizon, fog, sun, ambient), stops at
// golden hour -> sunset -> blue hour -> night, mixed in OkLCh (?mix=rgb mixes linear RGB, for comparison). The sky dome
// samples a 64-texel elevation row baked on the CPU from the same ramp; fog takes the horizon colour of that row, so
// far trees fade into the sky band itself. Lighting is relative (key, ambient, lantern) with one exposure per stop.
import * as THREE from 'three';
import { srgbToLinear, linearToOklab, gradient, linearToSrgb } from './oklab.js';
import { U, HASH_GLSL } from './common.js';

const SUNSET_STOP = 0.36;               // the 'sunset' colour stop: the sun's disc sits just above the horizon (1.8 deg)
// slider position where the whole disc has gone below the horizon (elevation -0.6 deg, interpolated between the sunset
// and blue-hour stops); the lanterns light only after it, so no lit lantern is ever seen next to the sun's disc
export const SUNSET_T = +(SUNSET_STOP + (0.68 - SUNSET_STOP) * (1.8 + 0.6) / (1.8 + 5.5)).toFixed(4);
const LAMP_RAMP = 0.07;                // lanterns reach full output this far past sunset
const lin = (hex) => srgbToLinear([(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255]);
const scale = (c, k) => c.map((x) => x * k);
// a neutral 'hi' stop has no hue, so OkLCh keeps the hue of the coloured end on each side of it: peach fades to a bright
// pale band and the blue grows out of it, instead of the hue swinging through magenta or green between them
const neutral = (v) => [v, v, v];

// Stops: picked in sRGB (then decoded), sky values are radiance before exposure (<= 1, so the sRGB8 row holds them).
// Lightness falls stop to stop at the zenith and at the horizon, so the ramp is monotone across the slider.
const STOPS = [
  // golden hour: a saturated low sun, deeper zenith blue, thinner near haze and a lower exposure than a hazy midday
  { at: 0.00, name: 'golden hour', sunEl: 11, sunI: 8.0, exp: 0.8, fog: 0.00062,
    zen: lin(0x2e64c2), hi: neutral(0.72), mid: lin(0xf5c48e), hor: lin(0xffcc84), sun: lin(0xffb468), hemiS: lin(0xa0a4c8), hemiG: lin(0x8c6c4a), hemiI: 1.4 },
  { at: SUNSET_STOP, name: 'sunset', sunEl: 1.8, sunI: 4.6, exp: 1.3, fog: 0.00095,
    zen: lin(0x3a5ea8), hi: neutral(0.5), mid: lin(0xf7a678), hor: lin(0xff8a3a), sun: lin(0xff8236), hemiS: lin(0x8c96b8), hemiG: lin(0x6a4c38), hemiI: 1.3 },
  { at: 0.68, name: 'blue hour', sunEl: -5.5, sunI: 0.0, exp: 2.0, fog: 0.00105,
    zen: scale(lin(0x34497c), 0.62), hi: scale(lin(0x4b5690), 0.62), mid: scale(lin(0x6a6fa4), 0.62), hor: scale(lin(0xc0868a), 0.62), sun: lin(0xd08070), hemiS: lin(0x4a62a8), hemiG: lin(0x262630), hemiI: 1.1 },
  { at: 1.00, name: 'night', sunEl: -16, sunI: 0.0, exp: 1.4, fog: 0.0011,
    zen: scale(lin(0x101a38), 0.6), hi: scale(lin(0x141f42), 0.6), mid: scale(lin(0x1c2648), 0.55), hor: scale(lin(0x2c3050), 0.5), sun: lin(0x9fb4ff), hemiS: lin(0x2a3a6a), hemiG: lin(0x0e0e14), hemiI: 0.5 },
];
// night exposure is 1.5 EV under blue hour's: dark blue sky, black-ish silhouettes, only the lantern pools lit
const SUN_AZ = new THREE.Vector2(-0.35, -0.94).normalize();   // the sun sets left of the far end of avenue A (-z)
const MOON_DIR = new THREE.Vector3(0.45, 0.62, 0.64).normalize();

function lerpStops(t, key) {
  for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i].at || i === STOPS.length - 1) {
    const a = STOPS[i - 1], b = STOPS[i], f = Math.min(Math.max((t - a.at) / (b.at - a.at), 0), 1);
    return a[key] + (b[key] - a[key]) * f;
  }
  return STOPS[0][key];
}
function colourRamp(t, key, space) {
  if (space === 'rgb') {
    for (let i = 1; i < STOPS.length; i++) if (t <= STOPS[i].at || i === STOPS.length - 1) {
      const a = STOPS[i - 1][key], b = STOPS[i][key], f = Math.min(Math.max((t - STOPS[i - 1].at) / (STOPS[i].at - STOPS[i - 1].at), 0), 1);
      return a.map((v, k) => v + (b[k] - v) * f);
    }
  }
  return gradient(STOPS.map((s) => ({ at: s.at, color: s[key] })), t, 'oklch');
}

/** Everything the time slider sets, for slider position t (0 golden hour .. 1 night). */
export function stateAt(t, space = 'oklch') {
  t = Math.min(Math.max(t, 0), 1);
  const st = { t, space };
  for (const k of ['zen', 'hi', 'mid', 'hor', 'sun', 'hemiS', 'hemiG']) st[k] = colourRamp(t, k, space);
  st.sunEl = lerpStops(t, 'sunEl'); st.sunI = lerpStops(t, 'sunI'); st.hemiI = lerpStops(t, 'hemiI');
  st.fog = lerpStops(t, 'fog');
  // exposure interpolated in stops (log2), not linearly
  st.exp = 2 ** lerpStops(t, 'expLog');
  st.lampOn = Math.min(Math.max((t - SUNSET_T) / LAMP_RAMP, 0), 1);
  st.lampOn = st.lampOn * st.lampOn * (3 - 2 * st.lampOn);
  st.name = t < 0.26 ? 'golden hour' : t < 0.5 ? 'sunset' : t < 0.84 ? 'blue hour' : 'night';
  return st;
}
for (const s of STOPS) s.expLog = Math.log2(s.exp);

/** The 64-texel elevation row for a state, linear RGB per texel. u = sqrt(sin elevation): the peach band sits within
 * about 15 deg of the horizon (u < 0.5), a pale cool band above it, the saturated zenith blue from u = 0.72 up. */
export const ROW_AT = { hor: 0, mid: 0.24, hi: 0.46, zen: 0.72 };
export function skyRow(st, n = 64) {
  const stops = ['hor', 'mid', 'hi', 'zen'].map((k) => ({ at: ROW_AT[k], color: st[k] }));
  const row = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    if (st.space === 'rgb') {
      let j = 1; while (j < stops.length - 1 && u > stops[j].at) j++;
      const a = stops[j - 1], b = stops[j], f = Math.min(Math.max((u - a.at) / (b.at - a.at), 0), 1);
      row.push(a.color.map((v, k) => v + (b.color[k] - v) * f));
    } else row.push(gradient(stops, u, 'oklch'));
  }
  return row;
}
export const oklabL = (c) => linearToOklab(c)[0];

const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FS = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uRow;
uniform vec3 uSunDir, uSunGlow, uSunDisc, uHemiGround;
uniform float uSunVis, uStars, uClay;
${HASH_GLSL}
void main() {
  vec3 d = normalize(vDir);
  float e = max(d.y, 0.0);
  vec3 col = texture(uRow, vec2(sqrt(e) * (63.0 / 64.0) + 0.5 / 64.0, 0.5)).rgb;
  // below the horizon: the haze colour darkening toward the ground (hidden by the fields almost everywhere)
  col = mix(col, col * 0.55 + uHemiGround * 0.05, 1.0 - smoothstep(-0.08, 0.0, d.y));
  // forward scattering around the sun: wide glow and a tighter aureole, fading as the sun sinks below the horizon
  float c = max(dot(d, uSunDir), 0.0);
  float c2 = c * c, c4 = c2 * c2, c8 = c4 * c4;
  float hz = 1.0 - smoothstep(0.0, 0.45, e);
  float c16 = c8 * c8;
  // (the tight aureole is weaker while the sun is low, so the tone curve does not bleach the disc's surroundings white)
  float low = 1.0 - smoothstep(0.02, 0.2, uSunDir.y);
  col += uSunGlow * uSunVis * (0.6 * c8 * hz + 1.2 * (1.0 - 0.55 * low) * c16 * c16 + 0.35 * c4 * hz * hz + 0.25 * c2 * hz * hz * hz);
  // a glow lobe centred on the sun itself (not pulled down to the horizon), so the warm hotspot sits round the disc
  col += uSunGlow * uSunVis * (0.45 * c16 + 0.18 * c8);
  // the sun disc with a soft limb, while it is above the horizon; drawn larger than its true 0.53 deg (the eye reads
  // a low sun as larger). It replaces the sky behind it instead of adding to it: near the horizon its radiance is low
  // and red (thick air), so it stays a saturated orange-red disc in the paler glow instead of clipping to white
  float disc = smoothstep(0.99984, 0.9999, c) * smoothstep(-0.012, 0.004, uSunDir.y) * step(-0.002, d.y);
  col = mix(col, uSunDisc, disc);
  // stars: one candidate per direction cell, integer hash, only at night and well above the horizon
  if (uStars > 0.0) {
    vec3 g = d * 180.0; ivec3 cell = ivec3(floor(g)); vec3 h = hash33u(cell);
    vec3 sp = vec3(cell) + 0.25 + 0.5 * h;
    float r = length(g - sp), mag = step(0.982, hash33u(cell + ivec3(7, 3, 11)).x);
    col += vec3(0.85, 0.9, 1.0) * mag * (0.4 + 1.6 * h.z) * (1.0 - smoothstep(0.0, 0.22, r)) * uStars * smoothstep(0.05, 0.3, d.y) * 0.05;
  }
  if (uClay > 0.5) col = vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

export function createSky(scene, { space }) {
  const N = 64, data = new Uint8Array(N * 4);
  const rowTex = new THREE.DataTexture(data, N, 1);
  rowTex.colorSpace = THREE.SRGBColorSpace; rowTex.magFilter = THREE.LinearFilter; rowTex.minFilter = THREE.LinearFilter;
  rowTex.wrapS = rowTex.wrapT = THREE.ClampToEdgeWrapping;
  const uniforms = { uRow: { value: rowTex }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunGlow: { value: new THREE.Color() }, uSunDisc: { value: new THREE.Color() }, uHemiGround: U.uHemiGround,
    uSunVis: { value: 1 }, uStars: { value: 0 }, uClay: U.uClay };
  const mat = new THREE.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms, side: THREE.BackSide,
    depthWrite: false, depthTest: false, fog: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  dome.name = 'sky'; dome.renderOrder = -10; dome.frustumCulled = false; dome.userData.followsCamera = true;
  scene.add(dome);

  const fog = new THREE.FogExp2(0x000000, 0.0007);
  scene.fog = fog;

  let cur = null;
  function apply(t) {
    const st = stateAt(t, space);
    cur = st;
    const row = skyRow(st, N);
    row.forEach((c, i) => { const s = linearToSrgb(c); for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(Math.min(Math.max(s[k], 0), 1) * 255); data[i * 4 + 3] = 255; });
    rowTex.needsUpdate = true;
    U.uSkyZen.value.setRGB(...st.zen); U.uSkyMid.value.setRGB(...st.mid); U.uSkyHor.value.setRGB(...st.hor);
    // fog = the horizon of the same row
    fog.color.setRGB(...row[0]); U.uFogColor.value.copy(fog.color);
    // fog toward the sun picks up the orange glow of the sky there (zero once the sun is well down)
    U.uFogSun.value.setRGB(...st.sun).multiplyScalar(0.35 * THREE.MathUtils.smoothstep(st.sunEl, -6, 0) * (1 - THREE.MathUtils.smoothstep(st.sunEl, 6, 16)));
    fog.density = st.fog; U.uFogDensity.value = st.fog;
    // key light: the sun while it is up, then the moon (its intensity is zero through blue hour, so the swap is unseen)
    const el = THREE.MathUtils.degToRad(st.sunEl);
    const sunDir = new THREE.Vector3(SUN_AZ.x * Math.cos(el), Math.sin(el), SUN_AZ.y * Math.cos(el));
    uniforms.uSunVis.value = THREE.MathUtils.smoothstep(st.sunEl, -7, 1);
    uniforms.uSunGlow.value.setRGB(...st.sun).multiplyScalar(0.9);
    // the disc reddens and dims as it sinks (more air): green and blue drop faster than red, and the radiance stays low
    // enough that the tone curve keeps its colour instead of clipping it to white
    { const k = THREE.MathUtils.clamp(st.sunEl / 11, 0, 1);
      uniforms.uSunDisc.value.setRGB(st.sun[0], st.sun[1] * (0.4 + 0.6 * k), st.sun[2] * (0.15 + 0.85 * k)).multiplyScalar(1.4 + 8.6 * k * k); }
    // the sky shader always uses the sun direction (glow); lights and surfaces use the key direction
    uniforms.uSunDir.value.copy(sunDir);
    // the low warm sun keeps its long shadows until its disc crosses the horizon
    const sunFade = THREE.MathUtils.smoothstep(st.sunEl, -0.6, 0.5);
    const moonI = 0.16 * THREE.MathUtils.smoothstep(t, 0.78, 1.0);
    if (sunFade > 0 || moonI <= 0) { U.uSunDir.value.copy(sunDir); U.uSunCol.value.setRGB(...st.sun).multiplyScalar(st.sunI * sunFade); }
    else { U.uSunDir.value.copy(MOON_DIR); U.uSunCol.value.setRGB(0.62, 0.72, 1.0).multiplyScalar(moonI); }
    U.uHemiSky.value.setRGB(...st.hemiS).multiplyScalar(st.hemiI);
    U.uHemiGround.value.setRGB(...st.hemiG).multiplyScalar(st.hemiI);
    uniforms.uStars.value = THREE.MathUtils.smoothstep(t, 0.7, 0.95);
    U.uLampI.value = st.lampOn * 7.0;
    return st;
  }
  return { dome, fog, apply, get state() { return cur; }, rowTex };
}

/** Sky ramp check (invariant skyRampEven). Two parts:
 * - lightness (Oklab L) at the zenith and the horizon at 9 slider positions must fall monotonically;
 * - the middle of every blend (each sky key between neighbouring time stops, and each segment of the vertical row at
 *   every stop) must not dip in lightness below both ends nor lose chroma: C(mid) >= 0.75 * mean(C(ends)) whenever an
 *   end is coloured (C > 0.02). An OkLCh blend keeps both (chroma is interpolated linearly); a linear RGB blend between
 *   distant hues greys out in the middle, so the same check fails with ?mix=rgb. */
export function skyRampSamples(space = 'oklch') {
  const pos = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const zen = [], hor = [];
  for (const t of pos) { const row = skyRow(stateAt(t, space), 64); zen.push(+oklabL(row[63]).toFixed(4)); hor.push(+oklabL(row[0]).toFixed(4)); }
  const mono = (a) => a.every((v, i) => i === 0 || v <= a[i - 1] + 1e-6);
  const LC = (c) => { const [L, a, b] = linearToOklab(c); return [L, Math.hypot(a, b)]; };
  const blends = [];
  const judge = (name, c0, c1, cm) => {
    const [L0, C0] = LC(c0), [L1, C1] = LC(c1), [Lm, Cm] = LC(cm);
    const dip = Math.min(L0, L1) - Lm, coloured = Math.max(C0, C1) > 0.02, ratio = coloured ? Cm / ((C0 + C1) / 2) : 1;
    blends.push({ name, Lends: [+L0.toFixed(3), +L1.toFixed(3)], Lmid: +Lm.toFixed(3), Cends: [+C0.toFixed(3), +C1.toFixed(3)], Cmid: +Cm.toFixed(3),
      chromaRatio: +ratio.toFixed(3), ok: dip <= 0.005 && ratio >= 0.75 });
  };
  // time blends: each key between neighbouring stops, mixed the way the page mixes them
  for (let i = 1; i < STOPS.length; i++) for (const k of ['zen', 'hi', 'mid', 'hor']) {
    const tm = (STOPS[i - 1].at + STOPS[i].at) / 2;
    judge(`${k} ${STOPS[i - 1].name}->${STOPS[i].name}`, STOPS[i - 1][k], STOPS[i][k], stateAt(tm, space)[k]);
  }
  // vertical row: each segment at each stop, middle texel of the segment
  const keys = ['hor', 'mid', 'hi', 'zen'];
  for (const S of STOPS) {
    const row = skyRow(stateAt(S.at, space), 1025);
    for (let j = 1; j < keys.length; j++) {
      const um = (ROW_AT[keys[j - 1]] + ROW_AT[keys[j]]) / 2;
      judge(`row ${keys[j - 1]}->${keys[j]} @${S.name}`, S[keys[j - 1]], S[keys[j]], row[Math.round(um * 1024)]);
    }
  }
  const bad = blends.filter((b) => !b.ok);
  const worstRatio = Math.min(...blends.map((b) => b.chromaRatio)), worstDip = Math.max(...blends.map((b) => Math.min(...b.Lends) - b.Lmid));
  return { space, positions: pos, zen, hor, monotone: mono(zen) && mono(hor), blendsChecked: blends.length, blendsFailing: bad.length,
    worstChromaRatio: +worstRatio.toFixed(3), worstLightnessDip: +worstDip.toFixed(4), failing: bad.slice(0, 8), blendsOk: bad.length === 0 };
}
