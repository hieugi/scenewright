// Paper backdrop and sky (used by lights.js). A full-screen quad drawn first, so it follows the camera
// (userData.followsCamera = true, the only screen-locked object allowed by the brief).
// Round 2 look (old Soviet cut-out animation, restored in round 4): flat opaque bands with ragged dry-brush edges instead of soft washes.
// Output is pigment transmittance like every paint material (1 = bare paper; post.js multiplies by the paper colour):
// - dusk: the island sits on cream paper; flat peach and lilac bands behind, slightly desaturated;
// - night (round 5): muted gouache indigo with three flat dry-brush bands stepping lighter and lilac-greyer toward the
//   horizon, stars as small soft dabs (no crosses), no paper margin (it read as a hard frame border).
import * as THREE from 'three';
import { uniforms as paintU } from './paint.js';

export function hexToT(hex, paperHex = '#f6f0e2') {
  // transmittance of a colour laid on the paper (linear), capped at 1
  const c = new THREE.Color(hex), p = new THREE.Color(paperHex);
  return new THREE.Vector3(Math.min(1, c.r / p.r), Math.min(1, c.g / p.g), Math.min(1, c.b / p.b));
}

export function createSky(ctx) {
  const uniforms = {
    uNight: paintU.uNight,
    uAspect: { value: 16 / 9 },
    uPeach: { value: hexToT('#f6c9a0') },
    uLilac: { value: hexToT('#b9a6d0') },
    // night colours are picked lighter than they should look: the tone map's toe deepens and saturates dark pigments
    uIndigo: { value: hexToT('#44467a') },
    uBand1: { value: hexToT('#4f4d7e') },
    uBand2: { value: hexToT('#5e5883') },
    uBand3: { value: hexToT('#706685') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform float uNight, uAspect;
      uniform vec3 uPeach, uLilac, uIndigo, uBand1, uBand2, uBand3;
      float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n2(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 x) { return 0.5 * n2(x) + 0.3 * n2(x * 2.1 + 3.7) + 0.2 * n2(x * 4.3 + 9.1); }
      void main() {
        vec2 p = vec2(vUv.x * uAspect, vUv.y);
        float f = fbm(p * 2.2), g = fbm(p * 9.0 + 4.0);
        float streak = n2(vec2(p.x * 2.5, p.y * 60.0));                 // horizontal dry-brush drags
        // ---- dusk: two flat bands of opaque paint (peach below, lilac above) on cream paper, ragged brush edges
        float e1 = 0.52 + (f - 0.5) * 0.16 + (n2(p * 18.0) - 0.5) * 0.015;
        float e2 = 0.72 + (fbm(p * 3.1 + 2.0) - 0.5) * 0.14 + (n2(p * 21.0) - 0.5) * 0.015;
        vec3 peach = mix(vec3(dot(uPeach, vec3(0.333))), uPeach, 0.82);
        vec3 lilac = mix(vec3(dot(uLilac, vec3(0.333))), uLilac, 0.82);
        vec3 dusk = vec3(1.0);
        dusk = mix(dusk, peach, step(e1, vUv.y));
        dusk = mix(dusk, lilac, step(e2, vUv.y));
        dusk *= 1.0 - step(e1, vUv.y) * (0.05 * (streak - 0.5) + 0.04 * smoothstep(0.6, 0.9, g));
        // ---- night: muted indigo, flat dry-brush bands toward the horizon, soft painted star dabs, no paper margin
        float hz = vUv.y + (f - 0.5) * 0.07 + (streak - 0.5) * 0.02;   // ragged, streaky band edges
        vec3 nightW = uIndigo;
        nightW = mix(nightW, uBand1, step(hz, 0.66));
        nightW = mix(nightW, uBand2, step(hz, 0.47));
        nightW = mix(nightW, uBand3, step(hz, 0.3));
        float drag = step(0.62, n2(vec2(p.x * 1.6, p.y * 48.0)) + (g - 0.5) * 0.2);
        nightW *= 1.0 + 0.05 * drag - 0.03 * step(0.72, n2(vec2(p.x * 3.0 + 7.0, p.y * 90.0)));
        // stars: small soft dabs of cream gouache, two cell sizes, varied size and strength, upper bands only
        float star = 0.0;
        for (int k = 0; k < 2; k++) {
          float cs = k == 0 ? 13.0 : 25.0;
          vec2 sc = floor(p * cs + float(k) * 7.3), sf = fract(p * cs + float(k) * 7.3) - 0.5 - (vec2(h2(sc + 3.0), h2(sc + 5.0)) - 0.5) * 0.5;
          float sh = h2(sc + 17.0 + float(k) * 31.0), sz = h2(sc + 29.0);
          float rad = (k == 0 ? 0.075 : 0.1) * (0.6 + 0.6 * sz);       // in cell units
          float d = length(sf * vec2(1.0, 1.15)) + (h2(sc + 61.0) - 0.5) * 0.01;
          float s = (1.0 - smoothstep(rad * 0.45, rad, d)) * (0.55 + 0.45 * h2(sc + 71.0));
          s *= step(k == 0 ? 0.95 : 0.93, sh) * step(0.5 + 0.1 * h2(sc + 53.0), hz);
          star = max(star, s);
        }
        nightW = mix(nightW, vec3(0.93, 0.86, 0.66), star * 0.85);
        vec3 night = nightW;
        gl_FragColor = vec4(mix(dusk, night, smoothstep(0.2, 0.8, uNight)), 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'paper-sky';
  mesh.userData.followsCamera = true;
  mesh.userData.noShadow = true;
  ctx.scene.add(mesh);
  return {
    mesh,
    update() { const s = ctx.renderer.getDrawingBufferSize(tmp); uniforms.uAspect.value = s.x / Math.max(1, s.y); },
    dispose() { ctx.scene.remove(mesh); mat.dispose(); },
  };
}
const tmp = new THREE.Vector2();
