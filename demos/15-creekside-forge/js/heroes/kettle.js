// Hammered copper kettle (~21 cm across the spout, 24 cm to the top of the bail). Owner: B4.
// Recipe: scenewright-materials recipes/hammered-metal.md (blows as pressed tool faces; height = soft minimum of the two
// lowest facets, displaced metal piled on the ridge; courses by latitude). Values: physical-values.js `copper`
// (F0 0.932, 0.623, 0.522; roughness 0.15–0.45). Tarnish (Cu2O) is a dielectric layer, never rust.
import { patchMaterial, floorRayFix, lathe, smoothProfile, taperedTube, woodMaterial, settleOn } from './common.js';

const ROWS = 48;

function rowCounts(geo, prof, pitch) {
  const S = geo.userData.profileS, out = new Float32Array(ROWS);
  for (let j = 0; j < ROWS; j++) {
    const s = (j + 0.5) * pitch;
    let k = 0; while (k < S.length - 2 && S[k + 1] < s) k++;
    const f = Math.min(1, Math.max(0, (s - S[k]) / Math.max(1e-6, S[k + 1] - S[k])));
    const r = prof[k][0] + (prof[k + 1][0] - prof[k][0]) * f;
    out[j] = Math.max(5, Math.round((2 * Math.PI * r) / pitch));
  }
  return out;
}

const HAMMER_GLSL = /* glsl */ `
uniform float uRowN[${ROWS}];
uniform float uPitch, uDepth, uSeed, uSMin, uSMax;
uniform vec3 uCopper, uOxide, uHeat;
varying float vS;
float b4sq(float x) { return x * x; }
// hammered-metal.md: facets of the 3x3 neighbourhood, courses by latitude, order statistics m1 <= m2.
// Returns (height, ridge, random of the facet that wins) and, in grad, the height's ANALYTIC gradient along the surface
// (metres per metre: x along increasing phi, y along increasing arc length s). Round 5: the normal is built from this
// gradient per pixel; the old surface-gradient bump took dFdx/dFdy of the height, which is constant over each 2x2 pixel
// quad, so every ridge (a kink in the height) came out as a stair-stepped edge and glints smeared over neighbours.
// Facets are spherical caps (ball peen, r^2), soft minimum and ridge narrowed so each dish keeps one clean glint.
vec3 hammered(float phi, float s, float rPix, out vec2 grad) {
  float m1 = 0.0, m2 = 0.0, r1 = 0.5;
  vec2 g1 = vec2(0.0), g2 = vec2(0.0);
  float yRow = s / uPitch, row = floor(yRow);
  for (int jj = -1; jj <= 1; jj++) {
    float rj = row + float(jj);
    int ri = int(clamp(rj, 0.0, ${ROWS - 1}.0));
    float N = uRowN[ri];
    float x = phi / 6.2831853 * N;
    float off = 0.5 * mod(rj, 2.0);
    float metresPerX = 6.2831853 * max(rPix, 0.01) / N;
    for (int i = -1; i <= 1; i++) {
      float ci = floor(x - off) + float(i);
      vec3 h = b4hash3(vec3(mod(ci, N), rj, uSeed));
      vec3 h2 = b4hash3(vec3(mod(ci, N), rj, uSeed + 1.0));
      if (h2.x > 0.97) continue;
      vec2 c = vec2(ci + 0.5 + off + (h.x - 0.5) * 0.4, rj + 0.5 + (h.y - 0.5) * 0.4);   // jitter breaks the course grid
      float Rm = 0.85 * (1.0 + 0.25 * (h.z - 0.5) * 2.0) * uPitch;   // contact radius 0.64..1.06 pitch: blows overlap
      vec2 d = vec2((x - c.x) * metresPerX, (yRow - c.y) * uPitch) / Rm;
      vec2 tilt = (vec2(h2.z, h2.y) - 0.5) * 0.7;           // each blow lands a little askew: its own glint direction
      float inner = 1.0 + dot(tilt, d) - dot(d, d);         // spherical cap (paraboloid) pressed by the ball peen
      if (inner <= 0.0) continue;                           // outside the contact patch: the unstruck sheet (0)
      float A = uDepth * (1.0 - 0.4 * h2.y);
      float f = -A * inner;
      vec2 gf = -A * (tilt - 2.0 * d) / Rm;
      if (f < m1) { m2 = m1; g2 = g1; m1 = f; g1 = gf; r1 = h.z; } else if (f < m2) { m2 = f; g2 = gf; }
    }
  }
  float k = 0.1 * uDepth;                       // ridge rounding (recipe 0.1–0.3 of depth): the narrow end
  float D = m2 - m1;
  float e = exp(-D / k);
  float soft = m1 - k * log(1.0 + e);
  vec2 gs = g1 + (e / (1.0 + e)) * (g2 - g1);
  float rw = 0.2 * uDepth;                      // ridge pile width in F2-F1 height: a narrow bead on the border
  float ridge = exp(-b4sq(D / rw));
  grad = gs + 0.04 * uDepth * ridge * (-2.0 * D / (rw * rw)) * (g2 - g1);
  return vec3(soft + 0.04 * uDepth * ridge, ridge, r1);
}
`;

function copperMaterial(THREE, ctx, name, { hammer, rowN, pitch = 0.01, depth = 0.0006, sMin = 0, sMax = 1, seed = 1 }) {
  const PV = ctx.lib.physicalValues.MATERIALS;
  const cu = PV.copper.albedo;
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.3, side: THREE.DoubleSide });
  patchMaterial(m, hammer ? 'copper-hammered' : 'copper-plain', {
    uniforms: {
      uRowN: { value: rowN || new Float32Array(ROWS).fill(12) }, uPitch: { value: pitch }, uDepth: { value: depth },
      uSeed: { value: seed }, uSMin: { value: sMin }, uSMax: { value: sMax },
      uCopper: { value: new THREE.Color(cu[0], cu[1], cu[2]) },
      uOxide: { value: new THREE.Color(0.36, 0.19, 0.13) },      // copper seen through a thin cuprite film: darker, browner F0 (estimate)
      uHeat: { value: new THREE.Color(0.26, 0.13, 0.13) },       // heat-tinted film near the base (estimate)
    },
    vertexPars: 'attribute float aS; varying float vS;',
    vertexMain: '#ifdef B4_HAS_S\n vS = aS;\n#else\n vS = 0.0;\n#endif',
    floorRay: floorRayFix(THREE, ctx.layout.shed),
    fragPars: HAMMER_GLSL,
    afterNormal: /* glsl */ `
    float b4Tarnish = 0.0; float b4Rough = 0.24; vec3 b4N0 = normal;
    {
      float rPix = length(vObjPos.xz);
      float phi = atan(vObjPos.z, vObjPos.x); if (phi < 0.0) phi += 6.2831853;
      float blotch = b4fbm(vObjPos * 38.0 + uSeed);
      float fine = b4fbm(vObjPos * 260.0);
      ${hammer ? `
      float inRange = smoothstep(uSMin, uSMin + 0.006, vS) * (1.0 - smoothstep(uSMax - 0.006, uSMax, vS)) * smoothstep(0.012, 0.025, rPix);
      vec2 hg;
      vec3 hm = hammered(phi, vS, rPix, hg);
      // facet normal per pixel from the analytic gradient: tangent along phi and along the profile (view space)
      vec3 Tp = b4objToView(vec3(-sin(phi), 0.0, cos(phi)));
      vec3 Ts = normalize(cross(Tp, normal));
      Tp = cross(normal, Ts);
      // far away (pitch under ~4 px) the facets fade to the mean sheet, their spread goes into roughness instead
      float px = length(fwidth(vObjPos));
      float near = 1.0 - smoothstep(0.12, 0.35, px / uPitch);
      float amp = inRange * near;
      normal = normalize(normal - amp * (hg.x * Tp + hg.y * Ts));
      normal = b4bump(-vViewPosition, normal, 0.000004 * fine);
      b4Rough = mix(0.24, mix(0.15, 0.22, hm.z), inRange);   // each facet polished by the hammer face, a little differently
      b4Rough += 0.06 * inRange * (1.0 - near);               // unresolved facets: their spread as roughness` : `
      normal = b4bump(-vViewPosition, normal, 0.000004 * fine);
      b4Rough = 0.24;`}
      // tarnish (Cu2O film) only where the polishing cloth does not reach: the base, the lid seam, under the shoulder
      // and where the lugs and spout join; a faint large blotch so the copper is not uniform. Never rust.
      // (base and lid seam only on the lathed body/lid, whose object space is the kettle's; small parts have local frames)
      float low = ${hammer ? '1.0 - smoothstep(0.0, 0.03, vObjPos.y)' : '0.0'};
      float seam = ${hammer ? 'exp(-b4sq((vObjPos.y - 0.128) / 0.005))' : '0.0'};
      float joints = exp(-b4sq(length(vObjPos - vec3(0.092, 0.036, 0.0)) / 0.022))
                   + exp(-b4sq(length(vec2(vObjPos.x, abs(vObjPos.z) - 0.094)) / 0.012)) * exp(-b4sq((vObjPos.y - 0.104) / 0.014));
      // round 5: a slight darkening in the ridges (polish does not reach the bottom of the creases between blows),
      // only where the ridge is resolved; joints a little stronger
      float ridgeT = ${hammer ? '0.05 * hm.y * inRange * near' : '0.0'};
      b4Tarnish = 0.6 * low + 0.55 * seam + 0.55 * clamp(joints, 0.0, 1.0) + 0.14 * smoothstep(0.5, 0.8, blotch) + ridgeT;
      b4Tarnish = clamp(b4Tarnish * (0.8 + 0.4 * fine), 0.0, 0.85);
      float heat = low * smoothstep(0.35, 0.65, blotch);
      vec3 ox = mix(uOxide, uHeat, heat);
      diffuseColor.rgb = mix(uCopper, ox, b4Tarnish);
      metalnessFactor = 1.0 - 0.15 * b4Tarnish;        // a thin oxide film on the metal: still mostly a metal reflection
      // specular AA on the smooth body normal only: with the analytic facet normal the crease between two blows is a
      // real discontinuity, and dFdx(normal) across it roughened a 2 px band on every ridge (a dark "grout" network).
      // The facets themselves are band-limited by the footprint fade above (near), their spread put into roughness.
      roughnessFactor = b4specAAk(b4N0, mix(b4Rough, 0.45, b4Tarnish), 0.004);
    }`,
  });
  if (hammer) m.defines = { B4_HAS_S: '' };
  ctx.materials.register(name, m, ['copper', 'metal', 'nonferrous']);
  return m;
}

export function buildKettle(ctx, h) {
  const { THREE } = ctx;
  const g = new THREE.Group(); g.name = 'kettle';
  // blows on a 10 mm pitch, 0.6 mm deep (± 40 %): facet slopes of ~6–10°, enough for one glint per facet under a
  // key light (0.3 mm on 11 mm gave ~3°: neighbouring glints merged into a few big blobs)
  const pitch = 0.01;
  // body: bottom centre → base edge → belly → shoulder → lid seat (walking up the outside)
  const bodyProf = smoothProfile(THREE, [[0.0, 0.0], [0.06, 0.0], [0.08, 0.002], [0.094, 0.012], [0.105, 0.04], [0.108, 0.058],
    [0.102, 0.085], [0.086, 0.108], [0.068, 0.123], [0.059, 0.129], [0.0585, 0.134]], 60);
  const bodyGeo = lathe(THREE, bodyProf, 96);
  const bodyMat = copperMaterial(THREE, ctx, 'kettleCopperHammered', { hammer: true, rowN: rowCounts(bodyGeo, bodyProf, pitch), pitch, sMin: 0.07, sMax: bodyGeo.userData.sTotal - 0.003, seed: 3 });
  const body = new THREE.Mesh(bodyGeo, bodyMat); body.castShadow = body.receiveShadow = true; g.add(body);
  // rolled rim of the lid seat
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0592, 0.0022, 10, 96), copperMaterial(THREE, ctx, 'kettleCopperPlain', { hammer: false }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.134; g.add(rim);
  const plain = rim.material;
  // lid: domed, hammered with its own courses, wooden knob
  const lidProf = smoothProfile(THREE, [[0.063, 0.1335], [0.06, 0.137], [0.048, 0.146], [0.028, 0.153], [0.008, 0.156], [0.0, 0.1562]], 32);
  const lidGeo = lathe(THREE, lidProf, 96);
  const lidMat = copperMaterial(THREE, ctx, 'kettleLidHammered', { hammer: true, rowN: rowCounts(lidGeo, lidProf, pitch * 0.8), pitch: pitch * 0.8, sMin: 0.004, sMax: lidGeo.userData.sTotal, seed: 9 });
  const lid = new THREE.Mesh(lidGeo, lidMat); lid.castShadow = true; g.add(lid);
  const wood = woodMaterial(THREE, ctx, 'kettleGripWood', { axis: 'z', base: [0.1, 0.05, 0.028], dark: [0.045, 0.022, 0.014], rough: 0.5 });
  const knobProf = smoothProfile(THREE, [[0.0, 0.155], [0.007, 0.1555], [0.006, 0.161], [0.011, 0.168], [0.009, 0.173], [0.0, 0.1745]], 20);
  const knob = new THREE.Mesh(lathe(THREE, knobProf, 32), woodMaterial(THREE, ctx, 'kettleKnobWood', { axis: 'y', base: [0.1, 0.05, 0.028], dark: [0.045, 0.022, 0.014] }));
  knob.castShadow = true; g.add(knob);
  // spout: tapered seamed tube from low on the belly, curving up and out
  const spoutCurve = new THREE.CatmullRomCurve3([[0.09, 0.034, 0], [0.122, 0.048, 0], [0.148, 0.082, 0], [0.163, 0.122, 0], [0.176, 0.152, 0]].map((p) => new THREE.Vector3(...p)));
  const spout = new THREE.Mesh(taperedTube(THREE, spoutCurve, { segments: 40, radial: 20, radius: (t) => 0.0165 - 0.0098 * Math.pow(t, 0.8) }), plain);
  spout.castShadow = true; g.add(spout);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.0068, 0.0011, 8, 24), plain);
  const tEnd = spoutCurve.getTangentAt(1); lip.position.copy(spoutCurve.getPointAt(1)); lip.lookAt(lip.position.clone().add(tEnd)); g.add(lip);
  // bail handle: copper wire through two riveted lugs, wooden grip
  for (const sz of [1, -1]) {
    const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0075, 0.012, 16), plain);
    lug.rotation.x = Math.PI / 2; lug.position.set(0, 0.104, sz * 0.094); g.add(lug);
  }
  const bail = new THREE.CatmullRomCurve3([[0, 0.104, 0.1], [0, 0.15, 0.106], [0, 0.205, 0.084], [0, 0.229, 0.036], [0, 0.231, 0], [0, 0.229, -0.036], [0, 0.205, -0.084], [0, 0.15, -0.106], [0, 0.104, -0.1]].map((p) => new THREE.Vector3(...p)));
  const wire = new THREE.Mesh(taperedTube(THREE, bail, { segments: 80, radial: 10, radius: () => 0.0032 }), plain); wire.castShadow = true; g.add(wire);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.064, 24, 1), wood);
  grip.rotation.x = Math.PI / 2; grip.position.set(0, 0.2305, 0); grip.castShadow = true; g.add(grip);

  // layout rot turned 0.75 rad so the inspect view sees the spout at ~45° and the bail as an arc, not edge-on
  g.rotation.y = h.rot - 0.75;
  g.position.set(h.x, h.y, h.z);
  ctx.scene.add(g);
  settleOn(THREE, g, h.y);
  return { group: g, materials: [bodyMat, lidMat, plain, wood] };
}
