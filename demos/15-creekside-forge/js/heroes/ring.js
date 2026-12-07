// Opal ring: white opal cabochon (7.6 × 6 mm) in a silver bezel on a comfort-fit band (inner Ø 17 mm). Owner: B4.
// Recipe: scenewright-materials recipes/opal-play-of-colour.md — Bragg domains (1.2 mm cells, each with its own plane
// normal g and sphere spacing d) light up only when the IN-STONE half vector of light and view lies within ~0.13 rad of
// g; colour λ = 2·n·d·cos(incidence); 3 depth samples along the refracted view ray; dark potch seams. Most domains are
// dark at any view, so the stone shows separate patches that switch as it turns, not a rainbow. Environment light
// adds the same law with the env radiance in each domain's mirror direction.
import { patchMaterial, floorRayFix, lathe, lightLoop, settleOn } from './common.js';

const OPAL_GLSL = /* glsl */ `
uniform float uDomain, uFire, uEnvFire;
vec3 gDomG[3]; float gDomD[3]; float gDomW[3];
// refraction normal for the domains: the dome normal pulled 60 % toward the stone's axis. Each domain then sees nearly
// one in-stone direction over its whole area, so it flashes as one patch of one hue (with the true curved normal the
// in-stone half vector swept across every domain and the stone showed one small rainbow spot).
vec3 gOpalN;
// band colour, 30 % toward its own grey: the fire seen through a milky body is less saturated than a pure spectral line
vec3 bandRGB(float nm) { vec3 d = (nm - vec3(607.0, 532.0, 457.0)) / vec3(43.0, 35.0, 33.0); vec3 c = exp(-0.5 * d * d); return mix(c, vec3(dot(c, vec3(0.3333))), 0.3); }
vec4 cell3D(vec3 q) {                                   // nearest jittered cell: xyz hash of its id, w = border gap (f2 − f1)
  vec3 c = floor(q), f = fract(q); float d1 = 9.0, d2 = 9.0; vec3 best = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z), h = b4hash3(c + o);
    vec3 r = o + 0.1 + 0.8 * h - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; best = h; } else if (d < d2) d2 = d;
  }
  return vec4(best, sqrt(d2) - sqrt(d1));
}
`;
const OPAL_LIGHT = /* glsl */ `
vec3 opalLight(vec3 P, vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 base) {
  vec3 vi = refract(-V, N, 1.0 / 1.45), li = -refract(-L, N, 1.0 / 1.45);
  if (dot(L, N) <= 0.0) return vec3(0.0);
  vec3 hh = normalize(li - vi);
  vec3 fire = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float ang = acos(clamp(dot(hh, gDomG[k]), -1.0, 1.0));
    float flash = exp(-(ang / 0.15) * (ang / 0.15)) * gDomW[k];
    fire += bandRGB(2.0 * 1.45 * gDomD[k] * max(dot(li, gDomG[k]), 0.0)) * flash * (1.0 - 0.25 * float(k));
  }
  return fire * radiance * uFire;
}
` + lightLoop('opalLight');

function opalMaterial(THREE, ctx) {
  // grey semi-black body, nearly neutral (round 3: the blue cast read as over-saturated); dark enough for the fire to read
  const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.2, 0.205, 0.215), roughness: 0.06, metalness: 0, ior: 1.45, clearcoat: 0.5, clearcoatRoughness: 0.03 });
  patchMaterial(m, 'opal', {
    uniforms: { uDomain: { value: 0.00055 }, uFire: { value: 4.2 }, uEnvFire: { value: 7.0 } },   // ×1.4: the soft domain weight averages ~0.7 of the old one   // 0.55 mm domains: ~130 on the face
    floorRay: floorRayFix(THREE, ctx.layout.shed),
    fragPars: OPAL_GLSL,
    lightPars: OPAL_LIGHT,
    afterNormal: /* glsl */ `
    {
      vec3 Vv = normalize(vViewPosition);
      gOpalN = normalize(mix(normal, normalize(b4objToView(vec3(0.0, 1.0, 0.0))), 0.6));
      vec3 vi = refract(-Vv, gOpalN, 1.0 / 1.45);
      vec3 viO = normalize(b4viewToObj(vi));
      float cosV = max(-dot(vi, gOpalN), 0.26);
      for (int k = 0; k < 3; k++) {
        float z = (float(k) + 0.5) / 3.0 * 0.0012;            // 0.2 .. 1.0 mm into the stone
        vec3 q = (vObjPos + viO * z / cosV) / uDomain;
        // warped cells: irregular, rounded domains instead of near-square Voronoi blocks
        q += 0.6 * (vec3(b4vnoise(q * 0.5), b4vnoise(q * 0.5 + 4.3), b4vnoise(q * 0.5 + 8.1)) - 0.5);
        vec4 cell = cell3D(q);
        vec3 gO = normalize(vec3(0.0, 1.0, 0.0) + 0.42 * (cell.xyz * 2.0 - 1.0));  // planes near the bedding (dome axis)
        gDomG[k] = normalize(b4objToView(gO));
        gDomD[k] = mix(165.0, 232.0, fract(cell.x * 7.13 + cell.z * 3.1));      // nm: blue-green common, some red
        gDomW[k] = smoothstep(0.02, 0.4, cell.w) * step(0.3, fract(cell.y * 5.7)); // soft edges (brightest mid-domain), dead domains
      }
      // milky body: faint blue-white scatter variation
      diffuseColor.rgb *= 0.92 + 0.1 * b4fbm(vObjPos / 0.002);
    }`,
    afterLights: /* glsl */ `
    {
      vec3 Pv = -vViewPosition, Vv = normalize(vViewPosition);
      reflectedLight.directSpecular += b4EachLight(Pv, gOpalN, Vv, vec3(0.0));
#ifdef USE_ENVMAP
      vec3 vi = refract(-Vv, gOpalN, 1.0 / 1.45);
      vec3 envFire = vec3(0.0);
      for (int k = 0; k < 3; k++) {
        vec3 li = reflect(vi, gDomG[k]);                      // the view ray after the domain's planes (heading out)
        if (dot(li, normal) <= 0.0) continue;
        vec3 Lout = refract(li, -normal, 1.45);              // leaving the stone, towards the light it shows
        if (dot(Lout, Lout) < 0.5) continue;                  // total internal reflection: no outside light
        vec3 rad = getIBLRadiance(-reflect(Lout, normal), normal, 0.15);   // radiance arriving from Lout
        envFire += bandRGB(2.0 * 1.45 * gDomD[k] * abs(dot(li, gDomG[k]))) * gDomW[k] * (1.0 - 0.25 * float(k)) * rad * 0.8;
      }
      reflectedLight.indirectSpecular += envFire * uEnvFire;
#endif
    }`,
  });
  ctx.materials.register('ringOpal', m, ['opal', 'gem']);
  return m;
}

export function buildRing(ctx, h) {
  const { THREE } = ctx;
  const PV = ctx.lib.physicalValues.MATERIALS;
  const ring = new THREE.Group(); ring.name = 'ring';
  const ag = PV.silver.albedo;
  const silver = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(ag[0] * 0.96, ag[1] * 0.95, ag[2] * 0.92), metalness: 1, roughness: 0.2 });
  patchMaterial(silver, 'silver-worn', {
    afterNormal: /* glsl */ `
    {
      float s = b4vnoise(vObjPos * vec3(24000.0, 1800.0, 24000.0));      // fine wear lines round the band
      float t = b4fbm(vObjPos * 900.0);
      normal = b4bump(-vViewPosition, normal, 0.0000008 * s);
      diffuseColor.rgb *= mix(1.0, 0.82, smoothstep(0.55, 0.8, t));      // light tarnish patches
      roughnessFactor = b4specAA(normal, 0.16 + 0.1 * t);
    }`,
  });
  ctx.materials.register('ringSilver', silver, ['silver', 'metal', 'nonferrous']);
  // band: comfort-fit ellipse cross-section (1.6 mm radial × 2.6 mm wide), walked counter-clockwise
  const rc = 0.0093, prof = [];
  for (let i = 0; i <= 32; i++) { const t = (i / 32) * Math.PI * 2; prof.push([rc + 0.0008 * Math.cos(t), 0.0013 * Math.sin(t)]); }
  const band = new THREE.Mesh(lathe(THREE, prof, 72), silver); ring.add(band);
  // setting: bezel cup + cabochon, built along +y, turned to face +x
  const setting = new THREE.Group();
  const cupProf = [[0.0, 0.0], [0.0034, 0.0], [0.0037, 0.0004], [0.0038, 0.0012], [0.0038, 0.0019], [0.0036, 0.0022], [0.0034, 0.0019], [0.00335, 0.0012]];
  setting.add(new THREE.Mesh(lathe(THREE, cupProf, 48), silver));
  const domeProf = [];
  for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI / 2; domeProf.push([0.0034 * Math.cos(a), 0.0011 + 0.0024 * Math.sin(a)]); }
  domeProf[domeProf.length - 1][0] = 0;
  const opal = new THREE.Mesh(lathe(THREE, domeProf, 64), opalMaterial(THREE, ctx));
  setting.add(opal);
  setting.scale.set(0.79, 1, 1);                         // oval, long axis along the circumference
  setting.rotation.z = -Math.PI / 2;                      // local +y → +x
  setting.position.set(rc + 0.0008 - 0.0007, 0, 0);
  ring.add(setting);
  // lying flat, tipped up on the setting (it is lower than the band): rest on the cup edge and the far band edge
  const drop = 0.0038 * 0.79 - 0.0013, span = rc + 0.0008 + 0.0022 + rc + 0.0006;
  const tilt = new THREE.Group(); tilt.add(ring); tilt.rotation.z = Math.atan2(drop, span);
  const g = new THREE.Group(); g.name = 'ring'; g.add(tilt);
  // turn so the stone faces the inspect view (layout rot is the tray frame; the stone side matters more)
  const d = ctx.layout.views.inspect.ring.dir;
  g.rotation.y = Math.atan2(-d[2], d[0]) + 0.3;
  g.position.set(h.x, h.y, h.z);
  ctx.scene.add(g);
  settleOn(THREE, g, h.y);
  return { group: g, materials: [silver, opal.material] };
}
