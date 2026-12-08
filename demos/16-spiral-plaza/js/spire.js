// Spiral Plaza: the raymarched twisted spire. A cylinder proxy (back faces, so the camera may be inside it) runs the
// march in its fragment shader, clipped to the bounding cylinder, and writes gl_FragDepth so the spire sits in the
// mesh scene. ?diag=march writes the five march counters (raymarch-sdf.md §10) into an RGBA8 target; the page reads
// them back into __check().info.march. A hidden twisted mesh (layer 1) casts the spire's shadow into the sun's map.
import * as THREE from 'three';
import { U, LAMP_GLSL, HASH_GLSL, PLINTH_TOP, PLINTH_R } from './common.js';
import { SPIRE, SPIRE_CONST_GLSL, SPIRE_SDF_GLSL, twistLipschitz } from './spire-sdf.js';

const VS = /* glsl */ `
varying vec3 vWorld;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const FS = /* glsl */ `
varying vec3 vWorld;
uniform mat4 projectionMatrix;
uniform vec3 uOrigin, uSunDir, uSunCol, uHemiSky, uHemiGround, uSkyZen, uSkyMid, uSkyHor, uFogColor;
uniform float uFogDensity, uPixelAngle, uClay, uZero;
uniform int uSteps, uShadowSteps, uDiag, uBreak;
${HASH_GLSL}
${LAMP_GLSL}
${SPIRE_CONST_GLSL}
${SPIRE_SDF_GLSL}
bool bad(float x) { return !(abs(x) < 1e30); }   // NaN fails every comparison

// ray / bounding cylinder (radius RB, 0 <= y <= TOP); returns [tNear, tFar], empty when tFar <= tNear
vec2 cylInterval(vec3 ro, vec3 rd) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - RB * RB;
  vec2 tc = vec2(-1e9, 1e9);
  if (a > 1e-9) { float h = b * b - a * c; if (h < 0.0) return vec2(1.0, 0.0); h = sqrt(h); tc = vec2(-b - h, -b + h) / a; }
  else if (c > 0.0) return vec2(1.0, 0.0);
  vec2 ty = vec2(-1e9, 1e9);
  if (abs(rd.y) > 1e-9) { ty = vec2(-ro.y, TOP - ro.y) / rd.y; if (ty.x > ty.y) ty = ty.yx; }
  else if (ro.y < 0.0 || ro.y > TOP) return vec2(1.0, 0.0);
  return vec2(max(tc.x, ty.x), min(tc.y, ty.y));
}
// four-tap tetrahedral normal, unit-sign weights (technique by Inigo Quilez, "Normals for an SDF")
vec3 calcNormal(vec3 p, float e) {
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * mapD(p + k.xyy * e) + k.yyx * mapD(p + k.yyx * e) + k.yxy * mapD(p + k.yxy * e) + k.xxx * mapD(p + k.xxx * e));
}
// soft shadow over the spire's own field only, clipped to the bounding cylinder
float softShadow(vec3 ro, vec3 rd) {
  vec2 iv = cylInterval(ro, rd);
  float tMax = min(iv.y, 30.0), res = 1.0, t = 0.05;
  for (int i = 0; i < 32; i++) {
    if (i >= uShadowSteps || t > tMax) break;
    float h = mapD(ro + rd * t);
    res = min(res, 10.0 * h / t);
    if (res < 0.01) break;
    t += clamp(h, 0.03, 0.8);
  }
  return clamp(res, 0.0, 1.0);
}
// the sky ramp seen in a reflection (same stops as the dome, coarser); below the horizon the far fields are haze,
// so a reflected ray going down sees the horizon colour fading to the dark near ground
vec3 skyRad(vec3 d) {
  float e = max(d.y, 0.0), u = sqrt(e);
  vec3 c = u < 0.24 ? mix(uSkyHor, uSkyMid, u / 0.24) : mix(uSkyMid, uSkyZen, clamp((u - 0.24) / 0.48, 0.0, 1.0));
  // the ground seen in a reflection: the sunlit sandstone plaza (albedo times sun and sky irradiance), darker than the
  // sky above it, so a curved brass band shows a bright sky half and a warm darker ground half
  vec3 gr = vec3(0.6, 0.5, 0.36) * (uSunCol * max(uSunDir.y, 0.0) + uHemiSky * 0.8) / 3.14159265;
  return d.y < 0.0 ? mix(uSkyHor * 0.8, gr, smoothstep(0.0, 0.2, -d.y)) : c;
}
float D_GGX(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159265 * d * d); }

void main() {
  vec3 ro = cameraPosition - uOrigin, rd = normalize(vWorld - cameraPosition);
  vec2 iv = cylInterval(ro, rd);
  int f = 0;
  bool hit = false;
  float t = max(iv.x, 0.0), tPrev = t, d = 1e9;
  int i = 0;
  if (iv.y > iv.x && iv.y > 0.0) {
    float stepK = uBreak == 2 ? 2.5 : 1.0;            // control: an over-long step must raise "overshoot"
    for (i = 0; i < 192; i++) {
      if (i >= uSteps) break;
      float eps = max(0.0015, 0.5 * t * uPixelAngle);
      d = mapD(ro + rd * t);
      if (uBreak == 1 && i == 2) d = uZero / uZero;   // control: forces a NaN distance (0 / 0 from a uniform)
      if (bad(d)) { f |= 1; break; }
      if (d < -eps) {                                  // stepped inside: count it, then bisect back to the surface
        f |= 8;
        float a = tPrev, b = t;
        for (int j = 0; j < 5; j++) { float m = 0.5 * (a + b); if (mapD(ro + rd * m) < 0.0) b = m; else a = m; }
        t = b; hit = true; break;
      }
      if (d < eps) { hit = true; break; }
      tPrev = t;
      t += d * stepK;
      if (t > iv.y) break;
    }
    if (!hit && i >= uSteps) f |= (abs(d) < 10.0 * max(0.0015, 0.5 * t * uPixelAngle)) ? 2 : 4;
  }
  vec3 col = vec3(0.0);
  vec3 pw = uOrigin + ro + rd * t;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p, max(0.002, 0.6 * t * uPixelAngle));
    // material: brass parts, or brass beads along the twisted corners; else pale stone with ashlar courses
    vec3 q = twistQ(p);
    bool brass = sdBrass(p) < sdBody(p) + 1e-4;
    vec2 aq = abs(q.xz);
    // brass inlays along the twisted corners: one continuous spiral from the brass collar on the base course up, run
    // under each band (the band covers the joint, nothing crosses in front of it), so the twisted metal is seated at
    // both ends instead of stopping short of the collar and of every ring
    float yb = B0 + BS * clamp(floor((p.y - B0) / BS + 0.5), 0.0, NB - 1.0);
    float corner = step(HS - 0.2, min(aq.x, aq.y)) * step(p.y, 12.5) * step(COLLAR_H, p.y) * step(BAND_HH, abs(p.y - yb));
    brass = brass || corner > 0.5;
    float fp = t * uPixelAngle;                      // pixel footprint in metres: fades fine detail by distance
    vec3 albedo; float rough, metal;
    if (brass) {
      float patina = fbm2(vec2(atan(q.z, q.x) * 2.0, q.y * 3.0));
      // polished brass (F0 of brass, linear), a light dull patina in patches only
      albedo = mix(vec3(0.91, 0.78, 0.42), vec3(0.58, 0.50, 0.32), smoothstep(0.62, 0.9, patina) * 0.5);
      rough = mix(0.26, 0.34, smoothstep(0.4, 0.9, patina)); metal = 1.0;
    } else {
      // ashlar: courses 0.9 m high, blocks about 1.1 m long, the vertical joints staggered course to course
      float cy = floor(q.y / 0.9), course = abs(fract(q.y / 0.9) - 0.5) * 0.9;   // distance from the middle of a course
      float ang = atan(q.z, q.x) / 6.2831853 * 6.0 + 0.5 * mod(cy, 2.0);
      const float BLK_HALF = 3.14159265 * CIRC_R / 6.0;                     // half a block's length round the shaft
      float vert = abs(fract(ang) - 0.5) * 2.0 * BLK_HALF;                    // metres from the middle of a block
      float jointH = smoothstep(0.432 - max(fp, 0.004), 0.442, course);       // joints about 15 mm wide
      float jointV = smoothstep(BLK_HALF - 0.018 - max(fp, 0.004), BLK_HALF - 0.008, vert);
      float joint = max(jointH, jointV);
      vec2 cell = vec2(cy, floor(ang));
      float tint = hash12u(ivec2(cell));
      // warm pale limestone: block-to-block tint (some blocks honey, some paler), soft mottling and a fine grain that
      // fades with the pixel footprint
      float grain = fbm2(vec2(q.x + q.z, q.y) * 6.0);
      float fine = mix(0.5, vnoise2(vec2(atan(q.z, q.x) * 40.0, q.y * 55.0)), 1.0 - smoothstep(0.004, 0.02, fp));
      albedo = vec3(0.74, 0.67, 0.45) * (0.9 + 0.14 * tint) * (0.93 + 0.12 * grain) * (0.94 + 0.12 * fine);
      albedo *= mix(vec3(1.0), vec3(1.03, 0.99, 0.88), hash12u(ivec2(cell) + ivec2(3, 5)));
      albedo = mix(albedo, albedo * vec3(0.62, 0.58, 0.54), joint * (1.0 - smoothstep(0.02, 0.08, fp)));
      // a dark seating line where the stone meets each band (the ring is set into the stone, no gap)
      float bandD = abs(p.y - yb) - BAND_HH;
      albedo *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.07, bandD)) * step(B0 - BAND_HH - 0.2, p.y);
      // weathering: darker streaks run down under the brass bands
      float under = (1.0 - smoothstep(0.0, 0.6, mod(p.y - B0 + BS, BS))) * (0.5 + 0.5 * vnoise2(vec2(atan(q.z, q.x) * 8.0, 0.0)));
      albedo *= 1.0 - 0.18 * under;
      rough = 0.8; metal = 0.0;
    }
    if (uClay > 0.5) { albedo = vec3(0.5); rough = 0.7; metal = 0.0; }
    vec3 v = -rd, l = normalize(uSunDir), h = normalize(l + v);
    float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 1e-3), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
    float sh = (nl > 0.0 && uShadowSteps > 0) ? softShadow(p + n * 0.02, l) : 1.0;
    float ao = 1.0;
    for (int k = 1; k <= 3; k++) { float hh = 0.08 * float(k); ao -= (hh - mapD(p + n * hh)) * (0.9 / float(k)); }
    ao = clamp(ao, 0.25, 1.0) * mix(0.85, 1.0, smoothstep(0.0, 2.5, p.y));   // the plinth crowds the foot a little
    vec3 f0 = mix(vec3(0.04), albedo, metal), diff = albedo * (1.0 - metal);
    vec3 F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
    float a = rough * rough;
    float k2 = (a + 1.0) * (a + 1.0) / 8.0, vis = 1.0 / ((nl * (1.0 - k2) + k2) * (nv * (1.0 - k2) + k2) * 4.0);
    vec3 spec = D_GGX(nh, a) * F * vis;
    col = (diff / 3.14159265 + spec) * uSunCol * nl * sh;
    // ambient: sky above, and below a warm bounce from the sunlit sandstone plaza the spire stands on
    // (matte limestone: the sky term is warmed by the sunlit fields and plaza around it, so the shaded side stays buff,
    // not mauve-grey, and it is never mirrored).
    // Kept low so the sun's side reads clearly against the shaded side (about 3:1 or more at golden hour)
    // The sky term is exactly the hemisphere light the meshes get (three.js: mix(ground, sky, 0.5 + 0.5 n.y), times
    // the Lambert 1/pi), so the shaded shaft matches the shaded plinth of the same stone at every time of day. An extra
    // fill keyed to anything else (the lamps, the zenith's darkness) made the shaft brighter after sunset than at sunset.
    vec3 amb = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * n.y);
    col += diff / 3.14159265 * amb * ao;
    // warm bounce from the sunlit sandstone plaza onto the faces turned down and sideways: shaded limestone at golden
    // hour reads warm, lit from below by the ground, not cold grey under the blue sky alone
    col += diff / 3.14159265 * uSunCol * max(uSunDir.y, 0.0) * vec3(0.62, 0.5, 0.36) * (0.34 - 0.2 * n.y) * ao;
    if (metal > 0.5) {
      // brass mirrors the sky ramp by direction (blue-ish zenith on the tops of the bands, the warm horizon band at the
      // middle, the darker sunlit plaza on the undersides): that contrast is what reads as metal. Only the grazing
      // reflection is warmed (more at grazing angles) toward the horizon colour, so no band turns chrome-blue; roughness blurs a little of it
      // toward the ambient average
      float gz = pow(1.0 - nv, 3.0);
      vec3 Fr = f0 + (max(vec3(1.0, 0.86, 0.62) * (1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
      vec3 refl = reflect(rd, n);
      vec3 env = mix(skyRad(refl), uSkyHor * vec3(1.0, 0.9, 0.75), 0.4 + 0.45 * gz);
      col += Fr * mix(env, mix(uHemiGround, uHemiSky, 0.5) / 3.14159265, 0.35 * rough) * mix(1.0, ao, 0.5);
    }
    // the four ring lanterns light the spire: pools on the faces turned to each lamp, falling off with height
    col += (diff + f0 * metal * 0.6) * uLampColor * lanternIrr(pw, n) * exp(-max(pw.y - 3.4, 0.0) / 1.6);
    float fd = uFogDensity * length(pw - cameraPosition);
    col = mix(col, uFogColor, 1.0 - exp(-fd * fd));
  }
  if (uDiag == 1) {
    if (hit && (bad(col.r) || bad(col.g) || bad(col.b))) f |= 16;
    if (hit) f |= 32;                                // not a fault: lets the page prove the spire was drawn
    gl_FragColor = vec4(float(f) / 255.0, 0.0, 0.0, 1.0);
    vec4 cd = projectionMatrix * viewMatrix * vec4(pw, 1.0);
    gl_FragDepth = hit ? clamp(0.5 * cd.z / cd.w + 0.5, 0.0, 1.0) : gl_FragCoord.z;
    return;
  }
  if (!hit) discard;
  vec4 clip = projectionMatrix * viewMatrix * vec4(pw, 1.0);
  gl_FragDepth = clamp(0.5 * clip.z / clip.w + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

// Shadow caster: the same twisted, cone-shaved section as a mesh (only the sun's shadow camera sees layer 1).
function casterGeometry() {
  const S = SPIRE, rings = 72, segs = 40, pos = [], idx = [];
  const sq = (a) => {                         // radius of the rounded square along direction a (polar, by bisection)
    let lo = 0, hi = 2;
    const c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2, qx = Math.abs(c * m) - (S.HS - S.RR), qz = Math.abs(s * m) - (S.HS - S.RR);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - S.RR;
      if (d < 0) lo = m; else hi = m;
    }
    return lo;
  };
  for (let j = 0; j <= rings; j++) {
    const y = S.SHAFT_H * j / rings, cr = S.CONE_R0 * (S.CONE_H - y) / S.CONE_H;
    for (let i = 0; i < segs; i++) {
      const a = 2 * Math.PI * i / segs, r = Math.min(sq(a), cr);
      // the SDF rotates p by +K y into section space (q = R(Ky) p), so the section point at angle a sits at a - K y
      const w = a - S.K * y;
      pos.push(r * Math.cos(w), y, r * Math.sin(w));
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * segs + i, b = j * segs + (i + 1) % segs, c = a + segs, d = b + segs;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function createSpire(scene, { quality, diag, diagBreak }) {
  const S = SPIRE;
  const uniforms = {
    uOrigin: { value: new THREE.Vector3(0, PLINTH_TOP, 0) },
    uSunDir: U.uSunDir, uSunCol: U.uSunCol, uHemiSky: U.uHemiSky, uHemiGround: U.uHemiGround,
    uSkyZen: U.uSkyZen, uSkyMid: U.uSkyMid, uSkyHor: U.uSkyHor, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity,
    uLampColor: U.uLampColor, uLampI: U.uLampI, uPlazaLamps: U.uPlazaLamps, uClay: U.uClay,
    uPixelAngle: { value: 0.001 }, uZero: { value: 0 },
    uSteps: { value: quality.marchSteps }, uShadowSteps: { value: quality.spireShadowSteps },
    uDiag: { value: diag ? 1 : 0 }, uBreak: { value: diagBreak === 'nan' ? 1 : diagBreak === 'step' ? 2 : 0 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms, side: THREE.BackSide, fog: false });
  const proxyGeo = new THREE.CylinderGeometry(S.RB, S.RB, S.TOP, 24, 1, false);
  proxyGeo.translate(0, S.TOP / 2, 0);
  const proxy = new THREE.Mesh(proxyGeo, mat);
  proxy.position.set(0, PLINTH_TOP, 0);
  proxy.name = 'spire';
  proxy.layers.enable(2);                       // layer 2: the ?diag=march pass draws only the spire
  scene.add(proxy);

  const caster = new THREE.Mesh(casterGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  caster.position.copy(proxy.position); caster.castShadow = true; caster.layers.set(1); caster.name = 'spireShadowCaster';
  scene.add(caster);

  // CPU twin of the shaft field: a live Lipschitz probe for the twistCorrected invariant
  const rot = (x, z, a) => [Math.cos(a) * x - Math.sin(a) * z, Math.sin(a) * x + Math.cos(a) * z];
  const sdRoundSq = (x, z) => { const qx = Math.abs(x) - (S.HS - S.RR), qz = Math.abs(z) - (S.HS - S.RR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - S.RR; };
  const sdPrism = (x, y, z) => { const wx = sdRoundSq(x, z), wy = Math.abs(y - S.SHAFT_H / 2) - S.SHAFT_H / 2; return Math.min(Math.max(wx, wy), 0) + Math.hypot(Math.max(wx, 0), Math.max(wy, 0)); };
  // GLSL mat2(c, s, -s, c) * v = (c x - s z, s x + c z)
  const shaft = (x, y, z, div) => { const [a, b] = rot(x, z, S.K * y); return sdPrism(a, y, b) / div; };
  function lipschitzProbe(div, n = 4000) {
    let worst = 0, seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
      const ang = rnd() * 2 * Math.PI, rad = S.RB * (0.9 + 0.099 * rnd()), y = 0.5 + rnd() * (S.SHAFT_H - 1);
      const p = [rad * Math.cos(ang), y, rad * Math.sin(ang)];
      let dx = rnd() * 2 - 1, dy = rnd() * 2 - 1, dz = rnd() * 2 - 1; const l = Math.hypot(dx, dy, dz) || 1;
      const e = 0.01; const q = [p[0] + dx / l * e, p[1] + dy / l * e, p[2] + dz / l * e];
      if (Math.hypot(q[0], q[2]) > S.RB) continue;
      worst = Math.max(worst, Math.abs(shaft(...p, div) - shaft(...q, div)) / e);
    }
    return worst;
  }

  return {
    proxy, caster, uniforms, material: mat,
    setPixelAngle(camera, heightPx) { uniforms.uPixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(heightPx, 1); },
    twistReport() {
      const L = twistLipschitz(S.K, S.RB);
      const src = mat.fragmentShader;
      const divides = /return sdPrism\(twistQ\(p\)\) \/ TWIST_DIV;/.test(src) && /#define TWIST_DIV L_TWIST/.test(src) &&
        /const float L_TWIST = 0\.5 \* \(K \* RB \+ sqrt\(K \* K \* RB \* RB \+ 4\.0\)\);/.test(src);
      const slopeCorrected = lipschitzProbe(L), slopeRaw = lipschitzProbe(1);
      return { k: +S.K.toFixed(5), rMax: S.RB, L: +L.toFixed(5), naiveL: +Math.hypot(1, S.K * S.RB).toFixed(5), divides,
        slopeCorrected: +slopeCorrected.toFixed(4), slopeUncorrected: +slopeRaw.toFixed(4) };
    },
  };
}
export { PLINTH_R };
