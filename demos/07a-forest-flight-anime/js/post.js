// Single-pass post (scenewright-lighting units-exposure.md §9, trimmed for the light profile):
// scene → HalfFloat RT (MSAA per tier) → clear depth, draw the ladybug with its own camera (camera-relative coordinates, near 4 mm)
// → composite: Neutral tone map (Khronos), background-painting grade (slight saturation, warm), light vignette, screen-fixed paper grain, dither.
// Round 2 drops the radial blur (rays from one point): sun shafts are now near-parallel cards placed along the in-scene sun direction.
import * as THREE from 'three';

const quadVS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Post {
  constructor(renderer, q) {
    this.r = renderer; this.q = q;
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true, samples: q.msaa });
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.mComp = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() }, uGrain: { value: 1 } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tSrc; uniform float uTime, uGrain; uniform vec2 uRes; varying vec2 vUv;
      vec3 neutral(vec3 c) { const float s = 0.8 - 0.04, d = 0.15; float x = min(c.r, min(c.g, c.b)); float o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
        float p = max(c.r, max(c.g, c.b)); if (p < s) return c; float dd = 1.0 - s; float np = 1.0 - dd * dd / (p + dd - s); float g = 1.0 - 1.0 / (d * (p - np) + 1.0); return mix(c * (np / p), vec3(np), g); }
      float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 c = texture2D(tSrc, vUv).rgb;
        c = max(c, 0.0); if (any(isnan(c))) c = vec3(0.0); // block NaN before tone mapping (units-exposure.md §9)
        c = neutral(c);
        c = pow(c, vec3(1.0 / 2.2));
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 1.12);                               // slight saturation, painterly color
        c *= vec3(1.02, 1.0, 0.97);                              // slightly warm
        vec2 q = vUv - 0.5; c *= mix(vec3(1.0), vec3(0.72, 0.84, 0.82), smoothstep(0.08, 0.5, dot(q, q) * 1.6)); // dark teal-tinted vignette, bright center
        // paper grain: fixed to the screen (does not change per frame ⇒ no flicker), very light, stronger in bright areas
        vec2 px = gl_FragCoord.xy * (1080.0 / max(uRes.y, 1.0));
        float g = vn(px * 0.45) * 0.6 + vn(px * 1.3 + 17.0) * 0.4;
        c *= 1.0 + (g - 0.5) * 0.045 * uGrain * (0.4 + 0.6 * l);
        float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + fract(uTime * 7.0) * 37.0, vec2(0.06711056, 0.00583715))));
        c += (n - 0.5) / 255.0;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }` });
  }
  setSize(w, h) { this.main.setSize(w, h); this.mComp.uniforms.uRes.value.set(w, h); }
  render(scene, camera, t, open = 0, scene2 = null, cam2 = null) {
    const r = this.r;
    r.setRenderTarget(this.main); r.render(scene, camera);
    if (scene2) { const ac = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(scene2, cam2); r.autoClear = ac; }
    this.mComp.uniforms.tSrc.value = this.main.texture; this.mComp.uniforms.uTime.value = t % 240;
    this.quad.material = this.mComp; r.setRenderTarget(null); r.render(this.scene, this.cam);
  }
}
