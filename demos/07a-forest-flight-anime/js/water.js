// Painted-style water (round 2: soft vertical reflection streaks, sparkles as white strokes): lake (flat elliptical disc), river and stream (strip along the flow axis). Color by depth bands, fake reflection
// (dark forest at low angles, sky at high angles), bright streaks moving with the flow, foam rim in the shallows, sparkle when looking toward the sun,
// thin mist over the lake surface. No real reflection (very light profile). One mesh per water zone, freed once passed.
import * as THREE from 'three';
import { COMMON } from './shaders.js';

function waterMaterial(U) {
  const vs = /* glsl */`${COMMON}
  attribute vec3 aW; // (along the flow m, across -1..1, depth m)
  uniform float uFlow;
  varying vec3 vWP, vW;
  void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vW = aW; gl_Position = projectionMatrix * viewMatrix * wp; }`;
  const fs = /* glsl */`${COMMON}
  uniform float uFlow, uKind; // uKind: 0 lake, 1 river, 2 stream
  varying vec3 vWP, vW;
  void main() {
    vec3 V = normalize(uCamPos - vWP);
    float depth = vW.z;
    // ripples: two drifting noise layers (lake drifts very slowly, river with the flow)
    vec2 fl = vec2(vW.x * 0.08 - uFlow, vW.y * (uKind > 1.5 ? 0.7 : 1.6));
    // texture drift: the offset is an integer multiple of the texture period when uTime wraps (240 s), uFlow wraps at 2
    vec2 p1 = uKind < 0.5 ? vWP.xz / 9.0 + vec2(uTime / 240.0 * 2.0, 0.0) : fl;
    vec4 n1 = texture2D(uNoise, p1), n2 = texture2D(uNoise, (uKind < 0.5 ? vWP.xz / 3.5 - vec2(0.0, uTime / 240.0 * 5.0) : fl * vec2(3.0, 1.3) + 0.37));
    float amp = uKind < 0.5 ? 0.3 : 0.55; // lake calmer than river and stream; hand-painted water surface, few ripples
    vec3 N = normalize(vec3(((n1.r - 0.5) * 0.25 + (n2.g - 0.5) * 0.18) * amp, 1.0, ((n1.g - 0.5) * 0.25 + (n2.r - 0.5) * 0.18) * amp));
    vec3 deep = uKind > 1.5 ? vec3(0.04, 0.14, 0.11) : vec3(0.02, 0.12, 0.12), shallow = uKind > 1.5 ? vec3(0.16, 0.32, 0.22) : vec3(0.1, 0.3, 0.24); // clear green
    float dB = smoothstep(0.12, 0.4, depth) * 0.5 + smoothstep(0.6, 1.3, depth) * 0.5; // 3 bands
    vec3 base = mix(shallow, deep, dB);
    vec3 R = reflect(-V, N);
    // fake reflection: low angle = dark forest bank, high angle = sky (pale blue), a thin warm haze band in between
    vec3 Rf = normalize(vec3(R.x, 0.0, R.z));
    vec3 forest = vec3(0.04, 0.11, 0.06) + hazeCol(Rf) * 0.16; // reflected forest bank: dark green
    vec3 skyR = mix(hazeCol(Rf) * 0.8, vec3(0.32, 0.46, 0.62), smoothstep(0.3, 0.7, R.y));
    // reflected treeline silhouette: treetop outline by azimuth (noise seamless over the angle)
    float tl = (uKind < 0.5 ? 0.17 : 0.3) + 0.09 * texture2D(uNoise, Rf.xz * 0.35 + 0.5).r + 0.05 * texture2D(uNoise, Rf.xz * 1.7).g;
    vec3 refl = mix(forest, skyR, smoothstep(tl - 0.015, tl + 0.015, R.y));
    // soft vertical reflection streaks (round 2, painted style): angular coordinates around the camera ⇒ streaks run down the screen, stretching into the distance
    vec2 rel = vWP.xz - uCamPos.xz; float ang = atan(rel.y, rel.x), Lh = length(rel);
    float streak = texture2D(uNoise, vec2(ang * 3.0, Lh * 0.015)).r * 0.6 + texture2D(uNoise, vec2(ang * 9.0, Lh * 0.04)).g * 0.4;
    refl *= uKind < 0.5 ? 0.92 + 0.15 * smoothstep(0.3, 0.75, streak) : 0.78 + 0.45 * smoothstep(0.3, 0.75, streak); // calm lake: very faint streaks
    float fr = 0.04 + 0.96 * pow(1.0 - max(V.y, 0.0), 5.0);
    fr = smoothstep(0.05, 0.4, fr) * 0.7 + 0.12;
    vec4 at = atlasAt(vWP.xz);
    float vis = visBand(at.r);
    vec3 c = mix(base * (uSkyAmb * 0.9 + uSunCol * 0.25 * vis), refl, fr);
    if (uKind > 0.5) c += hazeCol(Rf) * (uKind > 1.5 ? 0.16 : 0.1) * (0.5 + 0.5 * vis); // stream/river surface tinted with sky haze
    // sparkle: shaped bright streaks (not noise dots) when looking toward the sun
    float sp = pow(max(dot(R, uSunDir), 0.0), 60.0);
    float dash = texture2D(uNoise, vec2(ang * 40.0, Lh * 0.5)).g;                  // short horizontal white strokes (painted), not noise dots
    float glint = smoothstep(0.42, 0.5, sp * (0.6 + n2.b)) * smoothstep(0.55, 0.62, dash);
    c += uSunCol * glint * 1.4 * vis;
    // cartoon wave lines: thin sky-colored lines following noise (not noise dots)
    float wl = abs(n1.r - 0.55); float line = (1.0 - smoothstep(0.006, 0.016, wl)) * smoothstep(0.45, 0.7, n2.g);
    c += vec3(0.35, 0.45, 0.5) * line * (uKind < 0.5 ? 0.0 : 0.06) * (1.0 - smoothstep(15.0, 45.0, length(vWP - uCamPos)));
    // flow streaks (river, stream)
    if (uKind > 0.5) { float st = smoothstep(0.62, 0.72, texture2D(uNoise, fl * vec2(0.5, 1.0)).g) * (1.0 - abs(vW.y)); c += vec3(0.4, 0.5, 0.45) * st * 0.12 * (0.4 + vis); }
    // foam at the shallow edge
    // bright rim at the shallow edge (hides the jagged water/ground cut), one continuous foam band
    float rimW = uKind > 1.5 ? 0.12 : uKind > 0.5 ? 0.22 : 0.18;
    float foam = 1.0 - smoothstep(rimW * 0.45, rimW, depth + 0.03 * (n1.b - 0.5));
    float shore = (1.0 - smoothstep(rimW, rimW * 2.6, depth)) * (1.0 - foam);
    c = mix(c, c * 1.35 + vec3(0.03, 0.05, 0.04), shore * 0.6);
    c = mix(c, vec3(0.78, 0.8, 0.72) * (0.55 + 0.5 * vis), foam * 0.85);
    c = mix(c, vec3(0.55), uClay * 0.7);
    // mist over the lake: distant water fades faster than the ground
    vec3 d = vWP - uCamPos; float L = length(d);
    float mist = uKind < 0.5 ? 0.35 * smoothstep(5.0, 60.0, L) : 0.0;
    c = mix(c, hazeCol(d / L), mist);
    gl_FragColor = vec4(applyFog(c, vWP), 1.0);
  }`;
  return new THREE.ShaderMaterial({ uniforms: { ...U, uFlow: { value: 0 }, uKind: { value: 0 } }, vertexShader: vs, fragmentShader: fs });
}

export class Water {
  constructor(G) { this.G = G; this.F = G.F; this.items = new Map(); this.root = new THREE.Group(); G.scene.add(this.root); this.origin = [0, 0]; this.built = 0; this.disposed = 0; }
  _build(ev) {
    const F = this.F, P = [], W = [], I = [];
    const gnd = (x, z) => F.ground(x, z);
    if (ev.type === 'lake') {
      const rings = [0, 0.25, 0.45, 0.62, 0.76, 0.86, 0.93, 1.0, 1.06, 1.13], seg = 72, c = Math.cos(ev.rot), s = Math.sin(ev.rot);
      for (let k = 0; k < rings.length; k++) for (let i = 0; i < seg; i++) {
        const a = i / seg * Math.PI * 2, u = Math.cos(a) * rings[k] * ev.a, v = Math.sin(a) * rings[k] * ev.b;
        const x = ev.x + u * c - v * s, z = ev.z + u * s + v * c;
        P.push(x, ev.level, z); W.push(0, 0, Math.max(0, ev.level - gnd(x, z)));
      }
      for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) { const a = k * seg + i, b = k * seg + (i + 1) % seg; I.push(a, b, a + seg, b, b + seg, a + seg); }
    } else {
      const river = ev.type === 'river', step = river ? 3 : 1.25, cols = river ? 7 : 5, hw = ev.w / 2 + (river ? 1.4 : 0.7);
      const z0 = ev.z - ev.len, n = Math.round(2 * ev.len / step);
      let along = 0;
      for (let r = 0; r <= n; r++) {
        const z = z0 + r * step, xc = F.riverX(ev, z), m = F.riverSlope(ev, z), L = Math.sqrt(1 + m * m), lvl = F.streamLevel(ev, z);
        if (r) along += step * L;
        for (let k = 0; k < cols; k++) {
          const v = (k / (cols - 1)) * 2 - 1, x = xc + v * hw * L;
          P.push(x, lvl, z); W.push(along * ev.flow, v, Math.max(0, lvl - gnd(x, z)));
        }
      }
      for (let r = 0; r < n; r++) for (let k = 0; k < cols - 1; k++) { const a = r * cols + k, b = a + cols; I.push(a, b, a + 1, a + 1, b, b + 1); } // upward face (+y)
    }
    // local coordinates around the zone center (avoids float32 precision loss)
    for (let i = 0; i < P.length; i += 3) { P[i] -= ev.x; P[i + 2] -= ev.z; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aW', new THREE.Float32BufferAttribute(W, 3)); g.setIndex(I);
    g.computeBoundingSphere();
    const mat = waterMaterial(this.G.U); mat.uniforms.uKind.value = ev.type === 'lake' ? 0 : ev.type === 'river' ? 1 : 2;
    const m = new THREE.Mesh(g, mat); m.renderOrder = 1;
    m.userData.ev = ev;
    this.root.add(m); this.built++;
    return m;
  }
  update(camX, camZ, t) {
    const evs = this.F.eventsNear(camX - 260, camX + 260, []);
    const want = new Set();
    for (const e of evs) if (e.type !== 'meadow') want.add(e.k);
    for (const [k, m] of this.items) if (!want.has(k)) { this.root.remove(m); m.geometry.dispose(); m.material.dispose(); this.items.delete(k); this.disposed++; }
    for (const e of evs) if (e.type !== 'meadow' && !this.items.has(e.k)) { const m = this._build(e); m.position.set(e.x - this.origin[0], 0, e.z - this.origin[1]); this.items.set(e.k, m); }
    for (const m of this.items.values()) {
      const ev = m.userData.ev, sp = ev.type === 'river' ? 0.9 : 1.4;
      m.material.uniforms.uFlow.value = ((t * sp * 0.08) % 2 + 2) % 2; // mod 2: every layer sampled at ×0.5 / ×1 / ×3 wraps an exact integer number of periods
    }
  }
  rebase(ox, oz) { this.origin = [ox, oz]; for (const m of this.items.values()) { const e = m.userData.ev; m.position.set(e.x - ox, 0, e.z - oz); } }
}
