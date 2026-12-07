// Shared helpers for the hero objects (B4): GLSL snippets (integer hash, value noise, surface-gradient bump, specular
// AA, analytic box filter, light loop), the onBeforeCompile patch helper and a tapered sweep for tubes.
// Owner: B4 Hero objects. Techniques: scenewright-materials closeup.md §3 (specular AA), §7 (box filter), §9 (surface
// gradient), §10 (integer hash).

export const GLSL_COMMON = /* glsl */ `
varying vec3 vObjPos;
varying vec3 vObjN;
varying vec3 vOX; varying vec3 vOY; varying vec3 vOZ;     // object axes in view space (for object-space directions)
uvec3 b4pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 b4hash3(vec3 cell) { return vec3(b4pcg(uvec3(ivec3(cell) + 65536))) * (1.0 / 4294967295.0); }
vec3 b4hash3s(vec3 cell, float s) { return b4hash3(cell + vec3(0.0, 0.0, s * 97.0)); }
float b4vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = b4hash3(i).x, b = b4hash3(i + vec3(1, 0, 0)).x, c = b4hash3(i + vec3(0, 1, 0)).x, d = b4hash3(i + vec3(1, 1, 0)).x;
  float e = b4hash3(i + vec3(0, 0, 1)).x, g = b4hash3(i + vec3(1, 0, 1)).x, h = b4hash3(i + vec3(0, 1, 1)).x, k = b4hash3(i + vec3(1, 1, 1)).x;
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
float b4fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * b4vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s / 0.9375; }
// surface-gradient bump (closeup.md §9): p view position, n view normal, h height in metres
vec3 b4bump(vec3 p, vec3 n, float h) {
  vec3 dpx = dFdx(p), dpy = dFdy(p);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - grad);
}
// specular AA on the perturbed normal (closeup.md §3, Kaplanyan 2016)
float b4specAAk(vec3 n, float r, float kmax) {
  vec3 dndu = dFdx(n), dndv = dFdy(n);
  float variance = 0.25 * (dot(dndu, dndu) + dot(dndv, dndv));
  float a2 = clamp(pow(r, 4.0) + min(2.0 * variance, kmax), 0.0, 1.0);
  return sqrt(sqrt(a2));
}
float b4specAA(vec3 n, float r) { return b4specAAk(n, r, 0.18); }
// analytic box filter of a pulse train, 1 where fract(x) < duty, over footprint w (closeup.md §7)
float b4pulseI(float x, float duty) { return floor(x) * duty + min(fract(x), duty); }
float b4periodicBox(float x, float w, float duty) {
  w = max(w, 1e-4);
  return clamp((b4pulseI(x + 0.5 * w, duty) - b4pulseI(x - 0.5 * w, duty)) / w, 0.0, 1.0);
}
vec3 b4objToView(vec3 d) { return d.x * vOX + d.y * vOY + d.z * vOZ; }
vec3 b4viewToObj(vec3 d) { return vec3(dot(d, vOX), dot(d, vOY), dot(d, vOZ)); }
`;

/**
 * Patch a MeshStandard/Physical material. Every replace is verified (a missing chunk throws, so it shows in __check errors).
 * opts: uniforms, vertexPars, vertexMain (after begin_vertex), fragPars (after common), lightPars (after
 * lights_physical_pars_fragment), afterNormal (after normal_fragment_maps), afterMaterial (after
 * lights_physical_fragment), afterLights (after lights_fragment_end).
 */
export function patchMaterial(mat, key, opts = {}) {
  const uniforms = opts.uniforms || {};
  mat.userData.b4uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const rep = (src, find, add, where) => {
      if (!src.includes(find)) throw new Error(`b4 patch ${key}: chunk ${find} missing in ${where}`);
      return src.replace(find, `${find}\n${add}\n`);
    };
    sh.vertexShader = rep(sh.vertexShader, '#include <common>',
      `varying vec3 vObjPos; varying vec3 vObjN; varying vec3 vOX; varying vec3 vOY; varying vec3 vOZ;\n${opts.vertexPars || ''}`, 'vertex');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>',
      `vObjPos = position; vObjN = objectNormal;
       vOX = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
       vOY = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
       vOZ = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
       ${opts.vertexMain || ''}`, 'vertex');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', GLSL_COMMON + (opts.fragPars || ''), 'fragment');
    const fix = opts.floorRay ? opts.floorRay() : null;            // { pars, end } or null (sky visibility not installed)
    const lp = (fix ? fix.pars : '') + (opts.lightPars || '');
    if (lp) sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_physical_pars_fragment>', lp, 'fragment');
    if (opts.afterNormal) sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', opts.afterNormal, 'fragment');
    if (opts.afterMaterial) sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_physical_fragment>', opts.afterMaterial, 'fragment');
    if (fix || opts.afterLights) {
      const find = '#include <lights_fragment_end>';
      if (!sh.fragmentShader.includes(find)) throw new Error(`b4 patch ${key}: chunk ${find} missing in fragment`);
      sh.fragmentShader = sh.fragmentShader.replace(find, `${fix ? fix.end : find}\n${opts.afterLights || ''}\n`);
    }
  };
  mat.customProgramCacheKey = () => `b4:${key}`;
  return mat;
}

/**
 * Reflections that hit the shed floor (B4 local guard). The shed's sky-visibility model (look/skyvis.js, owner B5) lets a
 * reflected ray "leave through the open front" whenever it reaches the opening plane inside its x range and below the
 * eave, without checking the floor: a ray going down and forward passes under the floor and fetches the env's bright
 * ground haze at full strength. On the kettle's lower front (normals facing down toward the camera) that was the flat
 * white hard-edged patch (straight edge = the opening's side). This rewrites the call in this material's copy of
 * lights_fragment_end to also block rays that reach the opening plane below the floor. No-op when sky visibility is not
 * installed. Returns a function for patchMaterial({ floorRay }).
 */
export function floorRayFix(THREE, shed) {
  const I = shed.inner, zEdge = I.z1 + (shed.overhang ?? 0.45), fy = shed.floorY;
  const call = 'tbRayOut( tbP, tbR )';
  return () => {
    const end = THREE.ShaderChunk.lights_fragment_end;
    if (!end.includes(call) || !THREE.ShaderChunk.lights_pars_begin.includes('float tbRayOut(')) return null;
    return {
      pars: /* glsl */ `
float b4RayOut(vec3 p, vec3 d) {
  float o = tbRayOut(p, d);
  float ins = tbInsideShed(p);
  if (ins <= 0.0 || d.z <= 0.02) return o;
  float t = (${zEdge.toFixed(4)} - p.z) / d.z;
  float qy = p.y + d.y * t;                                   // height where the ray crosses the opening plane
  float blocked = 1.0 - smoothstep(${(fy - 0.05).toFixed(4)}, ${(fy + 0.05).toFixed(4)}, qy);   // below the floor: hit the floor first
  return mix(o, mix(1.0, 0.05, ins), blocked);
}
`,
      end: end.split(call).join('b4RayOut( tbP, tbR )'),
    };
  };
}

/** GLSL: loop over the scene's punctual lights and call FN(dirView, radiance) for each (no shadows). */
export const lightLoop = (fn) => /* glsl */ `
vec3 b4EachLight(vec3 P, vec3 N, vec3 V, vec3 base) {
  vec3 acc = vec3(0.0);
  IncidentLight dl;
#if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) { getDirectionalLightInfo(directionalLights[i], dl); if (dl.visible) acc += ${fn}(P, N, V, dl.direction, dl.color, base); }
#endif
#if NUM_POINT_LIGHTS > 0
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) { getPointLightInfo(pointLights[i], P, dl); if (dl.visible) acc += ${fn}(P, N, V, dl.direction, dl.color, base); }
#endif
#if NUM_SPOT_LIGHTS > 0
  for (int i = 0; i < NUM_SPOT_LIGHTS; i++) { getSpotLightInfo(spotLights[i], P, dl); if (dl.visible) acc += ${fn}(P, N, V, dl.direction, dl.color, base); }
#endif
  return acc;
}
`;

/**
 * Tapered sweep along a curve: rings of `radial` vertices, radius r(t) (metres), optional end caps.
 * Returns a BufferGeometry with position, normal, uv.
 */
export function taperedTube(THREE, curve, { segments = 32, radial = 16, radius = () => 0.01, capStart = false, capEnd = false, ovalY = 1 } = {}) {
  const frames = curve.computeFrenetFrames(segments, false);
  const pos = [], nrm = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, P);
    const r = radius(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      N.copy(frames.normals[i]).multiplyScalar(c).addScaledVector(frames.binormals[i], s * ovalY).normalize();
      pos.push(P.x + (frames.normals[i].x * c + frames.binormals[i].x * s * ovalY) * r,
        P.y + (frames.normals[i].y * c + frames.binormals[i].y * s * ovalY) * r,
        P.z + (frames.normals[i].z * c + frames.binormals[i].z * s * ovalY) * r);
      nrm.push(N.x, N.y, N.z); uv.push(j / radial, t);
    }
  }
  for (let i = 0; i < segments; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const cap = (t, flip) => {
    curve.getPointAt(t, P); const T = curve.getTangentAt(t).multiplyScalar(flip ? 1 : -1);
    const c0 = pos.length / 3; pos.push(P.x, P.y, P.z); nrm.push(T.x, T.y, T.z); uv.push(0.5, t);
    const ring = (t === 0 ? 0 : segments) * (radial + 1);
    const base = pos.length / 3;
    for (let j = 0; j <= radial; j++) {
      const k = ring + j; pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); nrm.push(T.x, T.y, T.z); uv.push(0, t);
    }
    for (let j = 0; j < radial; j++) flip ? idx.push(c0, base + j, base + j + 1) : idx.push(c0, base + j + 1, base + j);
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Drop a group so its world bbox bottom sits exactly at y (contact height). */
export function settleOn(THREE, obj, y) {
  obj.updateWorldMatrix(true, true);
  const b = new THREE.Box3().setFromObject(obj, true);
  obj.position.y += y - b.min.y;
  obj.updateWorldMatrix(true, true);
}

/**
 * Revolve a profile [[r, y], ...] (metres, in order along the surface) around +y. Normals come from the profile
 * tangent (n = (y', −r') turned by φ), so they point to the left of the walking direction: walk up the outside, down the
 * inside. Attributes: position, normal, uv (φ/2π, s/sTotal), aS (arclength along the profile, metres).
 */
export function lathe(THREE, prof, segs = 96) {
  const n = prof.length, S = [0];
  for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const pos = [], nrm = [], uv = [], aS = [], idx = [];
  for (let i = 0; i < n; i++) {
    const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)];
    let dr = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dr, dy) || 1; dr /= l; dy /= l;
    const nr = dy, ny = -dr;
    for (let j = 0; j <= segs; j++) {
      const f = (j / segs) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f);
      pos.push(prof[i][0] * c, prof[i][1], prof[i][0] * s);
      nrm.push(nr * c, ny, nr * s);
      uv.push(j / segs, S[i] / S[n - 1]); aS.push(S[i]);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segs; j++) {
    const a = i * (segs + 1) + j, b = a + segs + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  g.setIndex(idx);
  g.userData.sTotal = S[n - 1];
  g.userData.profileS = S;
  return g;
}

/** Sample a smooth profile through control points [[r, y], ...] (Catmull-Rom), `count` points. */
export function smoothProfile(THREE, pts, count = 64) {
  const c = new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y)));
  return c.getSpacedPoints(count - 1).map((v) => [Math.max(0, v.x), v.y]);
}

/** Oiled hardwood (handles, grips, knobs): grain along object `axis`, rings in the cross-section. Tags wood. */
export function woodMaterial(THREE, ctx, name, { axis = 'x', base = [0.16, 0.085, 0.045], dark = [0.07, 0.035, 0.02], rough = 0.48, ringsPerM = 900 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: rough, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.35 });
  const sw = { x: 'vec3(p.x, p.y, p.z)', y: 'vec3(p.y, p.x, p.z)', z: 'vec3(p.z, p.x, p.y)' }[axis];
  patchMaterial(m, `wood-${axis}`, {
    uniforms: { uWoodA: { value: new THREE.Color(...base) }, uWoodB: { value: new THREE.Color(...dark) }, uRings: { value: ringsPerM } },
    fragPars: 'uniform vec3 uWoodA; uniform vec3 uWoodB; uniform float uRings;',
    afterNormal: /* glsl */ `
    {
      vec3 p = vObjPos; vec3 q = ${sw};                     // q.x along the grain
      float warpN = b4fbm(vec3(q.x * 18.0, q.y * 140.0, q.z * 140.0));
      float rr = length(q.yz + vec2(0.031, -0.017)) * uRings + 3.0 * warpN;
      float w = fwidth(rr);
      float late = b4periodicBox(rr, w, 0.28);
      float pores = b4fbm(vec3(q.x * 60.0, q.y * 2600.0, q.z * 2600.0));
      vec3 col = mix(uWoodA, uWoodB, clamp(0.75 * late + 0.25 * smoothstep(0.55, 0.8, pores), 0.0, 1.0));
      col *= 0.85 + 0.3 * b4vnoise(q * vec3(9.0, 40.0, 40.0));
      diffuseColor.rgb = col;
      float h = -0.00004 * late - 0.00003 * smoothstep(0.6, 0.85, pores);
      normal = b4bump(-vViewPosition, normal, h);
      roughnessFactor = b4specAA(normal, roughnessFactor + 0.08 * late);
    }`,
  });
  ctx.materials.register(name, m, ['wood', 'oiled']);
  return m;
}
