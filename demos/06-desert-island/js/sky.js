// Sky: one cheap full-screen pass (large sphere around the camera). Hand-painted colour bands by hour (lighting/sky-sun.md
// section 3), sun disc, moon with maria, stars (fully off under overcast), multi-layer 2D clouds drifting with the wind, horizon haze,
// lightning flashes. Triangular dither after tone mapping to avoid banding.
import * as THREE from 'three';
import { COMMON, SKY } from './glsl.js';

export function buildSky(G) {
  const U = G.uniforms;
  const vs = /* glsl */`
varying vec3 vW;
void main(){ vec4 w = modelMatrix*vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; gl_Position.z = gl_Position.w*0.99999; }`;
  const fs = /* glsl */`
${COMMON}
${SKY}
uniform vec3 uFogCol; uniform float uHorizonHaze;
varying vec3 vW;
void main(){
  vec3 rd = normalize(vW - cameraPosition);
  vec3 c = skyGrad(rd);
  c += starField(rd);
  c += moonDisc(rd);
  float mu = dot(rd, uSunDir);
  float sd = ss(0.999980, 0.999987, mu);              // sun disc ~0,6° (slightly larger than real)
  c += uSunDisc*sd;
  vec4 cl = clouds(rd, 0.);
  c = mix(c, cl.rgb, cl.a);
  // horizon haze by weather
  float hz = 1. - ss(-0.02, 0.10 + 0.25*uHorizonHaze, rd.y);
  c = mix(c, uFogCol, hz*uHorizonHaze);
  if (rd.y < 0.) c = mix(c, uFogCol, 0.6);
  c = mix(c, vec3(0.18)*length(uZen + uMid + uHor)*0.6, uClay*0.5);
  gl_FragColor = vec4(max(c, 0.), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + 37.) - 1.)/255.;
}`;
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, fragmentShader: fs, depthWrite: false, depthTest: false, side: THREE.BackSide });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.name = 'sky';
  return mesh;
}

/** CPU version of the sky colour bands (same formula as the GLSL) — to get the fog colour and sky light for the hemisphere light. */
export function skyGradCPU(rd, U) {
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sun = U.uSunDir.value;
  const hy = Math.max(rd[1] + 0.02, 0);
  const l1 = Math.hypot(rd[0], rd[2]) + 1e-5, l2 = Math.hypot(sun.x, sun.z) + 1e-5;
  const w = Math.pow(Math.min(1, Math.max(0, ((rd[0] * sun.x + rd[2] * sun.z) / (l1 * l2)) * 0.5 + 0.5)), 2.2);
  const m = (a, b, k) => [a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k];
  const hor = m(U.uHorA.value, U.uHor.value, w), mid = m(U.uMidA.value, U.uMid.value, w * w), zen = m(U.uZenA.value, U.uZen.value, w);
  const k1 = ss(0, 0.1, hy), k2 = ss(0.06, 0.65, hy);
  return [0, 1, 2].map((i) => { const c = hor[i] + (mid[i] - hor[i]) * k1; return c + (zen[i] - c) * k2; });
}
