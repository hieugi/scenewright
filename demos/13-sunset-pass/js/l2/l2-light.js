// Level 2 night preset (scenewright-lighting rigs.md §5, stylized night): a different rig, not the day darkened.
//   key   cool moonlight from the front-left, high (readability over physics: with the key behind the moon disc every
//         face toward the camera went black; the reference lights its fronts the same way)
//   fill  hemisphere deep blue sky / near-black ground + a weak blue front fill so faces toward the camera still read
//   warm  only in the practicals (lamps, window, chest lamp) through the shared 8-light pool (fx.js), which also lights
//         the low mist (render.js atmo pass)
//   mist  low over the water (height fog with a 0.6 u scale), cool teal; frame edges fall dark, tilt-shift stronger
// Exposure is raised a little (≈ 1.2× the day), ambient kept low: rigs.md §5 "raise exposure, not ambient".
import * as THREE from 'three';
import { LT } from '../fx.js';
import { R } from '../render.js';
import { SH } from '../look.js';
import { LAY, toW } from './l2-common.js';
import { G } from '../state.js';

// r1-B: deep blue-green instead of flat cyan-blue: the sky term leans green-teal and drops (darker ambient), the moon
// key turns a little warmer and stronger so lit tops separate from shaded sides (value range, not a uniform wash), the
// shadow split-tone goes blue-green; warmth stays in the lamps.
export const NIGHT = {
  hemiSky: 0x2a5248, hemiGround: 0x0a120e, hemi: 1.0,
  moonCol: 0xc8d6e2, moon: 1.95, fillCol: 0x3e6276, fill: 0.3,
  // r2-B: less cyan grade (red no longer crushed to 0 in the shadows), a dimmer mist so the water stays near-black
  exposure: 1.2, saturation: 1.02, vignette: 0.5, cool: [0.0, 0.0015, 0.0045],
  mistAmb: [0.006, 0.013, 0.016], mist: [LAY.water - 0.15, 0.3, 0.34, 0.55],
  skyTop: [0.006, 0.014, 0.022], skyHor: [0.018, 0.042, 0.05], clear: 0x030706,
  coc: [-40, -30],   // the corridor term is always 1: blur comes from the screen-radius mask alone (edges only)
  // miniature blur at the frame edges (render.js: R.dofK radius scale, R.dofMask [start, full] of the screen-radius mask
  // in screen heights). r2-B: stronger (×2.4); with the band mask the top and bottom ~20 % and the corners soften. The third value is the horizontal weight of that radius (requested: render.js scales the x term by it, so
  // the mask becomes a top/bottom band; ignored until then).
  // r3-B: thinner bands (blurred area ≤ ~12 % of the frame: top/bottom ~6 % fully soft, ramp to 0 at ~10 %, corners)
  // and a smaller radius, so foreground plants and upcoming traps soften instead of turning into ghost discs
  // r4-B: radius 1.1 (was 1.5): foreground plants in the corners soften instead of smearing into ghosts
  dofK: 1.1, dofMask: [0.42, 0.52, 0.4], dofMaskRadial: [0.58, 0.9], levels: 56,
  // warm ground pools under every lamp (lampPools): radius in u, peak added linear colour (≈ 2700 K amber)
  pool: { r: 2.9, col: [0.2, 0.105, 0.036] },
};

export function applyNightLight() {
  const N = NIGHT;
  LT.hemi.color.set(N.hemiSky); LT.hemi.groundColor.set(N.hemiGround); LT.hemi.intensity = N.hemi;
  LT.sun.color.set(N.moonCol); LT.sun.intensity = N.moon;
  // from the front-left in road space (a toward the camera, b left), 52° up
  const [mx, mz] = toW(-0.5, -0.85), l = Math.hypot(mx, mz) || 1;
  LT.sunDir.set(mx / l * 0.62, 0.79, mz / l * 0.62).normalize();
  LT.fill.color.set(N.fillCol); LT.fill.intensity = N.fill;
  R.renderer.setClearColor(N.clear, 1);
  R.exposure = N.exposure;
  const a = R.mats.atmo.uniforms;
  a.uMistAmb.value.set(...N.mistAmb); a.uMist.value.set(...N.mist);
  a.uSkyTop.value.set(...N.skyTop); a.uSkyHor.value.set(...N.skyHor);
  a.uCoc.value.x = N.coc[0]; a.uCoc.value.y = N.coc[1];
  a.uOutline.value.set(0.01, 0.012, 0.025);
  const c = R.mats.comp.uniforms;
  c.uGrade.value.y = N.saturation; c.uGrade.value.z = N.vignette;
  c.uCool.value.set(...N.cool); c.uWarm.value.set(0.034, 0.016, -0.022);
  // the band mask needs render.js to read the third value (horizontal weight); until it does, a radial mask that keeps
  // clear of the play area (blurring the top band radially would also blur the sides)
  const aniso = /uDofMask\.z/.test(R.mats.atmo.fragmentShader || '');
  R.dofK = N.dofK; R.dofMask = aniso ? N.dofMask : N.dofMaskRadial;
  // r4-B: 56 posterize levels at night (28 by day): in the near-black water and ground the 8×8 ordered dither of the
  // 28-level quantizer stepped between levels 1 and 2 everywhere, an even screen-door grid; finer steps hide it
  c.uBloom.value.x = 0.28; c.uBloom.value.y = 0.4; c.uBloom.value.z = N.levels;
  SH.uSkyCol.value.setRGB(0.04, 0.085, 0.1);
}

/**
 * Warm amber pools on the ground under the lamps (r2-B): the pooled point lights reach only 8 lamps at a time and fall
 * off fast on the dark moss, so every lamp also gets an additive ground decal (one merged mesh, one draw call, the
 * grid follows the ground and fades out over water): radius ~2.9 u, peak ≈ 2700 K amber, a soft radial falloff with a
 * thinning dither, slow flicker per lamp. Depth-tested
 * (plants and characters in front hide it), no depth write, the alpha channel (character mask) left untouched.
 * lights: [{ x, y, z, kind, intensity }]; heightAt(x, z) → ground height. o: { r, col, kinds (RegExp) }.
 */
export function lampPools(group, lights, heightAt, o = {}) {
  const P = Object.assign({}, NIGHT.pool, o), re = o.kinds || /lamp|lantern|window/i;
  const list = lights.filter((l) => re.test(l.kind || '') && (l.intensity || 0) > 0 && !/arena|shrine/i.test(l.kind || ''));
  if (!list.length) return null;
  // r3-B: one merged mesh of 8×8 grids that follow the ground (each vertex at its own height), with a per-vertex weight
  // that drops to 0 over water and on another level (terrace step, plaza edge), so a pool never floats over the pond
  const NG = 8, pos = [], qd = [], wk = [], idx = [];
  list.forEach((l, li) => {
    const gy0 = heightAt ? heightAt(l.x, l.z) : 0, k = Math.min(1.4, Math.max(0.6, (l.intensity || 4) / 4)), v0 = pos.length / 3;
    for (let j = 0; j <= NG; j++) for (let i = 0; i <= NG; i++) {
      const u = i / NG * 2 - 1, v = j / NG * 2 - 1, x = l.x + u * P.r, z = l.z + v * P.r, gy = heightAt ? heightAt(x, z) : 0;
      const ok = gy > LAY.water + 0.08 && Math.abs(gy - gy0) < 0.35;
      pos.push(x, (ok ? gy : gy0) + 0.04, z); qd.push(u, v); wk.push(ok ? k : 0, li % 7);
    }
    for (let j = 0; j < NG; j++) for (let i = 0; i < NG; i++) { const a0 = v0 + j * (NG + 1) + i; idx.push(a0, a0 + NG + 1, a0 + 1, a0 + 1, a0 + NG + 1, a0 + NG + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(qd, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(wk, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uR: { value: P.r }, uCol: { value: new THREE.Vector3(...P.col) }, uTime: SH.uTime, uClay: SH.uClay, uDither: { value: R.ditherOfs } },
    vertexShader: `attribute vec2 aQ; attribute vec2 aK; varying vec2 vQ; varying float vK; varying float vS;
void main(){ vQ = aQ; vK = aK.x; vS = aK.y; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `precision highp float; varying vec2 vQ; varying float vK; varying float vS; uniform vec3 uCol; uniform float uTime; uniform float uClay; uniform vec2 uDither;
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main(){
  float r = length(vQ); if (r > 1.0 || vK < 0.02) discard;
  // r3-B: smooth radial falloff (no rings): a soft continuous core plus a dither whose density thins out outward
  float f = (1.0 - r * r); f *= f;
  float hn = fract(sin(dot(floor(gl_FragCoord.xy + uDither), vec2(12.9898, 78.233))) * 43758.5453);   // r4-B: noise, not a grid
  float lv = 0.85 * f + 0.15 * step(hn, f * 1.1);
  float fl = 0.9 + 0.06 * sin(uTime * 5.3 + vS * 2.1) + 0.04 * sin(uTime * 13.0 + vS * 4.7);
  gl_FragColor = vec4(uCol * lv * vK * fl * (1.0 - uClay), 0.0);
}`,
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const m = new THREE.Mesh(g, mat); m.name = 'l2lampPools'; m.frustumCulled = false; m.renderOrder = 2; group.add(m);
  return m;
}

/** Called by buildPlants (the last level-2 build step, after every lamp is placed): adds the pools once per world. */
export function autoLampPools(group) {
  const W = G.world; if (!W || !W.lights || W._lampPools || W.noAutoPools) return null;
  W._lampPools = lampPools(group, W.lights, W.heightAt);
  return W._lampPools;
}
