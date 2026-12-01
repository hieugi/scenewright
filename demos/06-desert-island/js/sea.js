// Sea surface: fan-shaped mesh around the fixed camera (dense near, sparse far), 8 Gerstner waves by wind level, fading out
// in shallow water and replaced by shore waves (glsl.js SHORE). Colour by depth (sand bottom seen through, per-channel absorption),
// Fresnel reflection of sky + clouds, fake island reflection (mask captured once), sun/moon glint with roughness
// increasing with distance (folds in small waves that cannot be drawn far away → no sparkle at the horizon), rain ripples, foam, shark fin wake.
import * as THREE from 'three';
import { CAM, WIND_DIR } from './config.js';
import { COMMON, SKY, SHORE, RIPPLE } from './glsl.js';

// [direction offset from the wind (degrees), wavelength (m), relative amplitude]
const WAVES = [[8, 44, 1.0], [-27, 27, 0.62], [33, 16.5, 0.46], [-12, 10.8, 0.33], [21, 7.1, 0.22], [-44, 4.6, 0.15], [58, 3.0, 0.10], [-70, 1.9, 0.06]];

export function buildSea(G) {
  const cx = CAM.pos[0], cz = CAM.pos[2];
  const yaw = Math.atan2(CAM.target[0] - cx, -(CAM.target[2] - cz));
  // Round 4 (light profile): same ring spacing as before up to 2.5 km, then 6 coarse rings to 30 km (past 2.5 km the sea
  // is a fogged gradient: the old mesh spent 25 % of its rings there), and 25 % fewer fan segments (still finer than
  // the ring spacing at every distance). 77k -> 41k vertices at med, same look.
  const SEGS = G.q === 'low' ? 140 : 180, HALF = 0.86; // ±49°
  const r0 = 3.5, rMid = 2500, r1 = 30000, f = Math.pow(r1 / r0, 1 / ((G.q === 'low' ? 220 : 320) - 1));
  const radii = [];
  for (let r = r0; r < rMid; r *= f) radii.push(r);
  const g = Math.pow(r1 / radii[radii.length - 1], 1 / 6);
  for (let i = 1; i <= 6; i++) radii.push(radii[radii.length - 1] * g);
  const RINGS = radii.length;
  const pos = new Float32Array(RINGS * SEGS * 3);
  for (let i = 0; i < RINGS; i++) {
    const r = radii[i];
    for (let j = 0; j < SEGS; j++) {
      const a = yaw + (j / (SEGS - 1) * 2 - 1) * HALF, k = (i * SEGS + j) * 3;
      pos[k] = cx + Math.sin(a) * r; pos[k + 1] = 0; pos[k + 2] = cz - Math.cos(a) * r;
    }
  }
  const idx = [];
  for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEGS - 1; j++) {
    const a = i * SEGS + j, b = a + 1, c = a + SEGS, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);

  const dirs = [], wl = [], amp = [];
  const wa = Math.atan2(WIND_DIR[1], WIND_DIR[0]);
  for (const [d, L, A] of WAVES) { const a = wa + d * Math.PI / 180; dirs.push(new THREE.Vector2(Math.cos(a), Math.sin(a))); wl.push(L); amp.push(A); }
  const U = G.uniforms;
  Object.assign(U, {
    uWaveDir: { value: dirs }, uWaveL: { value: wl }, uWaveA: { value: amp },
    uSea: { value: 0.3 }, uSteep: { value: 0.5 },
    uWaterN: { value: G.waterNormal }, uIslandMask: { value: null },
    uMaskBasis: { value: new THREE.Vector4() }, uMaskOrigin: { value: new THREE.Vector3() }, uMaskSize: { value: new THREE.Vector2(44, 22) },
    uIslSand: { value: new THREE.Color() }, uIslVeg: { value: new THREE.Color() },
    uFin: { value: new THREE.Vector4(0, 0, 0, 0) }, uGrey: { value: 0 },
    uFinP: { value: Array.from({ length: 7 }, () => new THREE.Vector2()) }, uFinV: { value: 1 },
  });

  const vs = /* glsl */`
${COMMON}
${SKY}
${SHORE}
uniform vec2 uWaveDir[8]; uniform float uWaveL[8]; uniform float uWaveA[8];
uniform float uSea, uSteep;
varying vec3 vW; varying vec3 vN; varying float vCrest; varying float vDist; varying vec3 vFogC;
uniform vec3 uFogCol;
void main(){
  vec3 p = position;
  float dist = length(p.xz - cameraPosition.xz);
  vec4 S = shoreAt(p.xz);
  float depth = -S.r;
  float shallow = ss(0.4, 7.0, depth)*(1. - 0.55*ss(30., 8., S.g)*step(0., S.g));   // open-sea swell hands over to the surf near the shore (stacked crests made spikes)
  vec3 disp = vec3(0.); vec3 n = vec3(0., 1., 0.); float crest = 0.;
  for (int i = 0; i < 8; i++){
    float L = uWaveL[i]; float k = 6.2832/L; float w = sqrt(9.81*k);
    float fade = ssd(L*55., L*12., dist);           // short waves fade out far away (the sparse mesh cannot draw them)
    float A = uWaveA[i]*uSea*0.34*shallow*fade;
    float Q = uSteep/(k*max(uSea*0.34, 0.05)*8.);
    vec2 D = uWaveDir[i];
    float ph = k*dot(D, p.xz) - w*uTime + float(i)*1.7;
    float c = cos(ph), s = sin(ph);
    disp.xz += Q*A*D*c; disp.y += A*s;
    n.xz -= D*k*A*c; n.y -= Q*k*A*s;
    crest += A*s;
  }
  // shore waves: phase bands run in, steepen, break
  if (S.g > 0.0) disp.y += shoreWave(S.g, S.b, 0.06*dist).x*ss(0.0, 0.6, S.g);
  p += disp;
  vW = p; vN = n; vCrest = crest; vDist = dist;
  { vec3 V = normalize(cameraPosition - p); vFogC = mix(skyGrad(normalize(vec3(-V.x, 0.0, -V.z))), uFogCol, 0.5); } // fog colour: per vertex (smooth)
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
}`;

  const fs = /* glsl */`
${COMMON}
${SKY}
${SHORE}
${RIPPLE}
uniform sampler2D uWaterN, uIslandMask;
uniform vec4 uMaskBasis; uniform vec3 uMaskOrigin; uniform vec2 uMaskSize;
uniform vec3 uIslSand, uIslVeg;
uniform float uSea, uWind, uRain, uGrey;
uniform vec2 uWindDir;
uniform vec3 uSunIrr, uMoonIrr, uSkyIrr, uGroundIrr, uMoonGlint;
uniform vec3 uFirePos, uFireCol;
uniform vec3 uFogCol; uniform float uFogDen;
uniform vec3 uSandCol;
uniform vec4 uFin;
uniform vec2 uFinP[7];   // short swim trail: [0] = current fin tip, then positions at t − 0,4 / 0,8 / 1,3 / 1,9 / 2,6 / 3,5 s
uniform float uFinV;     // speed (m/s), so the wake weakens when swimming slowly
// Coordinates along the swim path: x = distance behind the tip along the travelled path (negative = ahead, along the current heading),
// y = signed lateral distance to the path. The V wake and shark body are computed in this frame, so they bend as the shark turns.
vec2 finTrail(vec2 p){
  vec2 fd = vec2(cos(uFin.z), sin(uFin.z));
  vec2 rel = p - uFinP[0];
  float a0 = dot(rel, fd);
  vec2 best = vec2(-a0, rel.x*fd.y - rel.y*fd.x);
  float bd = a0 > 0. ? abs(best.y) : 1e9;
  float acc = 0.;
  for (int i = 0; i < 6; i++){
    vec2 A = uFinP[i], B = uFinP[i + 1], ab = B - A;
    float L = max(length(ab), 1e-4); vec2 tg = ab/L;
    float sp = clamp(dot(p - A, tg), 0., i == 5 ? 1e4 : L);   // last segment extended: water after it only "ages" further and fades by age
    vec2 q = A + tg*sp; float d = length(p - q);
    if (d < bd){ bd = d; best = vec2(acc + sp, -(tg.x*(p - A).y - tg.y*(p - A).x)); }
    acc += L;
  }
  return best;
}
varying vec3 vW; varying vec3 vN; varying float vCrest; varying float vDist; varying vec3 vFogC;

float D_GGX(float NoH, float a){ float a2 = a*a; float d = NoH*NoH*(a2 - 1.) + 1.; return a2/(PI*d*d); }
vec3 glint(vec3 N, vec3 V, vec3 L, vec3 E, float rough){
  if (L.y < -0.02) return vec3(0.);
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.), NoV = max(dot(N, V), 0.08), NoL = max(dot(N, L), 0.);
  float F = 0.02 + 0.98*pow(clamp(1. - dot(V, H), 0., 1.), 5.);
  vec3 s = E*D_GGX(NoH, rough*rough)*F*step(0.0, NoL)/(4.*NoV);
  float m = max(s.r, max(s.g, s.b));
  return s/(1. + m/24.);                      // soft energy clamp: prevents hot spots (raymarch.md section 5)
}

void main(){
  vec3 Pw = vW;
  float dist = vDist;
  vec4 S = shoreAt(Pw.xz);
  float sd = S.g;
  vec3 sw = sd > 0. ? shoreWave(sd, S.b, 0.06*dist) : vec3(0.);
  float depth = max(-S.r + Pw.y, 0.);
  // normals: Gerstner (crests) + shore waves + small waves from the texture (fading with distance) + rain ripples
  vec3 N = normalize(vN);
  if (sd > 0. && sd < 34.){
    float e = 0.35;
    vec2 g = vec2(shoreAt(Pw.xz + vec2(e, 0.)).g - sd, shoreAt(Pw.xz + vec2(0., e)).g - sd)/e;
    N = normalize(N + vec3(-g.x*sw.z, 0., -g.y*sw.z));
  }
  float near = ss(320., 25., dist);
  vec2 wv = uWindDir*uTime;
  vec2 d1 = texture(uWaterN, Pw.xz*0.085 + wv*0.018).rg*2. - 1.;
  vec2 d2 = texture(uWaterN, Pw.xz*0.23 - wv.yx*0.03 + 0.37).rg*2. - 1.;
  float ripAmp = (0.10 + 0.55*uWind)*near;
  N = normalize(N + vec3(d1.x + d2.x*0.6, 0., d1.y + d2.y*0.6)*ripAmp);
  if (uRain > 0.001 && dist < 45.) { vec2 rp = rainRipple(Pw.xz, uTime, uRain*ss(45., 12., dist)); N = normalize(N + vec3(rp.x, 0., rp.y)*0.5); }
  if (N.y < 0.05) N = normalize(vec3(N.x, 0.05, N.z));

  vec3 V = normalize(cameraPosition - Pw);
  float NoV = max(dot(N, V), 0.02);
  vec3 R = reflect(-V, N);
  if (R.y < 0.0) R.y = -R.y*0.4;
  R = normalize(R + vec3(0., 0.005, 0.));
  float F = 0.02 + 0.98*pow(clamp(1. - NoV, 0., 1.), 5.);

  // reflection: sky + clouds (few samples) + island (mask)
  vec3 refl = skyGrad(R);
  vec4 cl = clouds(R, 0.);
  refl = mix(refl, cl.rgb, cl.a);
  refl += moonDisc(R)*0.6;
  {
    vec3 f = vec3(uMaskBasis.x, 0., uMaskBasis.y);
    float den = dot(R, f);
    if (den > 0.05){
      float s = dot(uMaskOrigin - Pw, f)/den;
      if (s > 0.){
        vec3 q = Pw + R*s;
        vec3 side = vec3(uMaskBasis.z, 0., uMaskBasis.w);
        vec2 uv = vec2(dot(q - uMaskOrigin, side)/uMaskSize.x + 0.5, (q.y + 1.5)/uMaskSize.y);
        if (uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.){
          float m = texture(uIslandMask, uv).r;
          vec3 ic = mix(uIslSand, uIslVeg, ss(0.08, 0.22, uv.y));
          refl = mix(refl, ic, m*0.75*(1. - 0.6*uWind));
        }
      }
    }
  }

  // water body: sand bottom seen through (per-channel absorption) + turquoise scattering in the shallows, deep blue in deep water
  vec3 Eamb = uSkyIrr + uSunIrr*max(uSunDir.y, 0.) + uMoonIrr*max(uMoonDir.y, 0.);
  vec3 sig = vec3(0.42, 0.075, 0.045);
  float path = depth*(1. + 1./max(-refract(-V, N, 0.75).y, 0.25));
  vec3 Tr = exp(-sig*path);
  float caus = 0.9; if (dist < 60.) caus += 0.25*pow(texture(uWaterN, Pw.xz*0.16 + wv*0.02).a, 2.)*2.0*ss(60., 15., dist);
  vec3 bottomAlb = uSandCol*mix(1.0, 0.55, ss(0.6, 0.8, nz(Pw.xz*0.03).g)*ss(0.8, 2.5, depth)); // dark coral patches
  vec3 Ebot = (uSunIrr*max(uSunDir.y, 0.)*caus*exp(-sig*depth/max(uSunDir.y, 0.2)) + uSkyIrr*exp(-sig*depth*1.3) + uMoonIrr*max(uMoonDir.y, 0.)*0.6);
  vec3 bottom = bottomAlb*Ebot/PI;
  vec3 scShallow = vec3(0.020, 0.115, 0.105), scDeep = vec3(0.004, 0.022, 0.050);
  vec3 scat = mix(scShallow, scDeep, ss(1.2, 7., depth))*Eamb/PI*3.0;
  // shark: body submerged just below the surface following the fin (long slender dark shape, soft edges, wobbling with wave refraction) and a
  // faint shadow on the bottom in shallow water (projected along the sun direction). The V wake stays in the foam part below.
  float sharkM = 0., sharkSh = 0.;
  if (uFin.w > 0.01){
    vec2 fd = vec2(cos(uFin.z), sin(uFin.z));
    vec2 sideV = vec2(-fd.y, fd.x);
    float wob = sin(uTime*3.2)*0.5;
    vec2 tc = finTrail(Pw.xz + N.xz*0.45);                  // refraction: offset by the water surface normal; the body bends along the swim path
    float al = -tc.x + 0.6;                                  // body centre ~0,6 m behind the fin base
    float cr = tc.y - 0.10*wob*ss(0.2, -1.3, al)*(-al);      // tail sway
    float u = al/1.25;
    float hw = 0.34*sqrt(max(1. - u*u, 0.))*(u < 0. ? 1. + 0.3*u : 1.) + 0.05*ss(-1.5, -1.1, al)*ss(-0.9, -1.2, al); // tail stalk joined smoothly
    float body_ = ss(hw + 0.12, max(hw - 0.06, 0.), abs(cr))*ss(-1.45, -1.2, al)*ss(1.3, 1.0, al)*ss(0.02, 0.08, hw);
    vec2 tq = vec2(al + 1.5, abs(cr));                       // faint crescent tail fin, close to the tail stalk
    float tail = ss(0.22, 0.05, abs(tq.x + abs(cr)*0.6))*ss(0.5, 0.25, abs(cr));
    sharkM = clamp(max(body_, tail*0.8), 0., 1.)*uFin.w;
    // shadow on the bottom: body at 0,5 m depth, bottom at 'depth' → offset along the sun direction
    vec2 so = uSunDir.xz/max(uSunDir.y, 0.25)*max(depth - 0.5, 0.);
    vec2 rel2 = Pw.xz - (uFin.xy - fd*0.6 + so);
    float u2 = dot(rel2, fd)/1.4, c2 = dot(rel2, sideV);
    sharkSh = ss(0.45, 0.1, abs(c2) - 0.3*sqrt(max(1. - u2*u2, 0.)))*step(abs(u2), 1.)*uFin.w*ss(4.0, 1.0, depth);
  }
  bottom *= 1. - 0.45*sharkSh;
  vec3 body = bottom*Tr + scat*(1. - Tr.g);
  body = mix(body, vec3(0.012, 0.020, 0.024)*Eamb/PI, sharkM*0.85);
  { float bl = dot(body, vec3(0.2126, 0.7152, 0.0722)); body = mix(body, vec3(bl)*vec3(0.85, 1.0, 1.02), uGrey*0.55); }
  // thin wave crests lit through (steep shore waves, backlit)
  body += scShallow*Eamb/PI*4.0*ss(0.05, 0.4, sw.x)*(1. - ss(0., 10., sd))*0.6;

  // sun / moon glint: roughness increases with distance and wind
  float rough = clamp(0.07 + 0.12*uWind + dist*0.00055 + 0.05*uRain, 0.06, 0.55);
  vec3 spec = vec3(0.);
  if (dist < 6000.) {     // glints far away merge into one streak along the horizon: fade out (and skip the work past it)
    if (uSunIrr.g > 1e-5) spec += glint(N, V, uSunDir, uSunIrr, rough);
    if (uMoonGlint.g > 1e-5) spec += glint(N, V, uMoonDir, uMoonGlint*4.0, rough);
    spec *= ss(6000., 1500., dist);
  }
  // fire light reflected near the water's edge (only while it burns, only near the island)
  if (uFireCol.r > 1e-6 && dist < 120.) { vec3 Lf = uFirePos - Pw; float d2 = dot(Lf, Lf); vec3 Ef = uFireCol/d2; spec += glint(N, V, Lf*inversesqrt(d2), Ef, max(rough, 0.12)); }

  vec3 col = body*(1. - F) + refl*F + spec;
  // shark body: the dark mass under the surface also blocks some reflected sky light (readable at grazing view angles)
  col = mix(col, col*vec3(0.26, 0.34, 0.40), sharkM*0.75);

  // foam: breaking waves, waterline, whitecaps in strong wind, V wake behind the shark fin
  vec4 tx = texture(uWaterN, Pw.xz*0.21 + wv*0.01);
  float lace = ss(0.12, 0.55, tx.b);
  float foam = sw.y*(0.45 + 0.75*lace);
  foam += ss(3.0, 0.2, sd)*step(0.0, sd)*0.35*lace*ss(0.1, 0.4, uSurf);
  float cap = ss(0.55, 1.05, vCrest/max(uSea*0.34*1.6, 0.05))*ss(0.35, 0.85, uWind)*ss(900., 60., dist);
  vec2 wq = vec2(dot(Pw.xz, uWindDir), dot(Pw.xz, vec2(-uWindDir.y, uWindDir.x)));  // foam patches stretched along the wind
  float capN = nz(wq*vec2(0.035, 0.08) + wv*0.004).r*0.6 + nz(wq*vec2(0.11, 0.26) - wv*0.01).g*0.4;
  foam += cap*ss(0.50, 0.68, capN)*1.1;
  foam += ss(0.75, 1.0, uWind)*ss(0.56, 0.72, nz(wq*vec2(0.05, 0.4) + wv*0.006).g)*0.45*ss(700., 40., dist); // storm wind foam streaks
  if (uFin.w > 0.01){
    vec2 fd = vec2(cos(uFin.z), sin(uFin.z));
    vec2 rel = Pw.xz - uFin.xy;
    vec2 tw = finTrail(Pw.xz);                               // V wake opening behind the current heading, bending along an arc when turning
    float along = tw.x, across = abs(tw.y);
    // short Kelvin-style V: age of the water behind the fin = distance behind the tip / speed; fades by age exp(−age/1,2 s), fully gone
    // before ~4,4 s (clearly visible ~3,6 s ≈ 4–6,5 m at 1,1–1,7 m/s). The trail is only used within that window, so the V bends slightly when turning instead of becoming a swim path.
    float age = along/max(uFinV, 0.3);
    float aw = 0.16 + 0.02*along;
    float arm = exp(-((across - along*0.36)/aw)*((across - along*0.36)/aw))*ss(0., 0.4, along)*exp(-age/2.4)*(1. - ss(3.4, 4.4, age));
    float bow = exp(-dot(rel, rel)/0.05);
    float wk = ss(0.35, 0.9, uFin.w);   // diving: the wake fades within the first ~1,5 s of sinking (buoyancy drops 1 → 0 over 2 s)
    foam += (arm*0.9*clamp(uFinV/1.1, 0.25, 1.3) + bow*0.6*clamp(uFinV/1.1, 0.3, 1.))*wk*(0.5 + 0.7*lace);
  }
  foam = clamp(foam, 0., 1.);
  vec3 foamCol = vec3(0.82)*(uSunIrr*max(dot(N, uSunDir), 0.) + uSkyIrr + uMoonIrr*max(uMoonDir.y, 0.))/PI;
  col = mix(col, foamCol, foam);

  col = mix(col, vec3(0.18)*Eamb/PI + refl*F, uClay);
  // fog/haze by distance, colour taken from the horizon along the view direction
  vec3 fogC = vFogC;
  col = mix(col, fogC, 1. - exp(-(dist*uFogDen)*(dist*uFogDen)));   // same formula as Three's FogExp2
  col = mix(col, fogC, ss(1200., 9000., dist)*0.6);   // far away: blends into the horizon instead of a hard line
  float alpha = ss(0.0, 0.14, depth + 0.02);
  gl_FragColor = vec4(max(col, 0.), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5)/255.;
}`;
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.name = 'sea';
  return mesh;
}

/** Island silhouette mask seen horizontally along the camera direction (captured once) for the fake reflection on the sea. */
export function renderIslandMask(G, renderer, objects) {
  const fx = CAM.target[0] - CAM.pos[0], fz = CAM.target[2] - CAM.pos[2], l = Math.hypot(fx, fz);
  const f = [fx / l, fz / l], side = [-f[1], f[0]];
  const origin = new THREE.Vector3(0, 0, -45);
  const W = 44, H = 22;
  const rt = new THREE.WebGLRenderTarget(256, 128, { type: THREE.UnsignedByteType });
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H - 1.5, -1.5, 0.1, 400);
  cam.position.set(origin.x - f[0] * 150, 0, origin.z - f[1] * 150);
  cam.lookAt(origin.x, 0, origin.z);
  // ortho camera looks along f, horizontal axis = -side by camera convention; flipped back in the shader by the sign of side
  const sc = new THREE.Scene();
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05);
  white.clippingPlanes = [clip];
  sc.overrideMaterial = white;
  const parents = objects.map((o) => o.parent);
  objects.forEach((o) => sc.add(o));
  const prevClip = renderer.localClippingEnabled; renderer.localClippingEnabled = true;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(sc, cam);
  renderer.setRenderTarget(null); renderer.localClippingEnabled = prevClip;
  objects.forEach((o, i) => parents[i] && parents[i].add(o));
  rt.texture.minFilter = THREE.LinearFilter;
  const U = G.uniforms;
  // image horizontal axis: camera looks along f, screen right = f × up = (-f.z, 0, f.x)?? check: right = cross(f, up)
  const right = [-f[1], f[0]]; // cross((fx,0,fz),(0,1,0)) = (-fz, 0, fx)
  U.uIslandMask.value = rt.texture;
  U.uMaskBasis.value.set(f[0], f[1], right[0], right[1]);
  U.uMaskOrigin.value.copy(origin);
  U.uMaskSize.value.set(W, H);
  void side;
  return rt;
}
