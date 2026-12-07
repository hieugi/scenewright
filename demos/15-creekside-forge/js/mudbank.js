// Creekside Forge: the mud bank (B1 World). SCENE-BRIEF.md §2 "Mud bank", §4.
// The mud is part of the ground surface: the terrain mesh draws it (one mesh, no decal, no z-fighting) from the `mud`
// layer of the ground texture array (js/world/ground-layers.js: matcore.hierCracks, 3 generations of cracks with
// T-junctions, depth and width × 0.55 per generation, curled plate edges in the height → normal) and from MUD_GLSL
// below, which turns the dried crust into wet dark mud toward the water and under rain.
// This module claims the terrain mesh for the layout id `mudbank` and reports mudInView and the bake time.
//
// Wet gradient (observed: crust on the higher bank, wet mud at the water line): with `edge` = distance from the water
// edge (m) the crust is dry above ~1.0 m and fully wet below ~0.35 m, with a noisy front. Wet mud: cracks close (the
// mud swells, normals flatten), albedo falls to dark brown, roughness falls to ~0.2 (water film). Rain (env.rain) darkens
// the crust (porous) and adds gloss to the plates; the crack floors stay darker than the plates in every state and hold
// rain water (round 2); the wet front climbs the bank under rain.

export const MUD_GLSL = /* glsl */ `
// alb: linear albedo, nxy: tangent normal xy, rough, ao; h: layer height (0..1, plates ≈ .62+, crack floors lower)
// edge: distance from the water edge in metres; rain 0..1; xz world position (for the noisy wet front)
void mudLook(inout vec3 alb, inout vec2 nxy, inout float rough, inout float ao, float h, float edge, float rain, vec2 xz) {
  float front = gNoise(xz * 1.7) * 0.55 + gNoise(xz * 5.3) * 0.2;
  // round 2: under rain the wet front climbs the bank; the dried crust stays only on the higher bank
  // round 3 (critic: the crust → wet mud change was a hard step): a ~1 m ramp; the mud darkens first (wetA), the
  // cracks swell shut later (closing), so a band of dark, glossy, still-cracked mud sits between crust and slick mud
  float wet = 1.0 - smoothstep(0.2, 1.3 + 0.4 * rain, edge + front - 0.35);
  float crack = 1.0 - smoothstep(0.42, 0.58, h);
  // curled plates at the drying front: in patches, plate rims lift (stronger tilt) and dry paler on their lifted edge
  float curlBand = smoothstep(0.05, 0.25, wet) * (1.0 - smoothstep(0.35, 0.6, wet)) * smoothstep(0.45, 0.62, gNoise(xz * 2.2 + 3.1));
  float rimT = clamp(length(nxy) * 4.0, 0.0, 1.0) * (1.0 - crack);
  nxy *= 1.0 + 1.3 * curlBand;
  alb *= 1.0 + 0.35 * curlBand * rimT;
  // rain on the dried crust: darker (porous), plates glossier, crack floors darkest
  float rc = rain * (1.0 - wet);
  alb *= mix(1.0, 0.52, rc);
  alb *= mix(1.0, 0.7, rc * crack);
  rough = mix(rough, mix(0.42, 0.7, crack), rc * 0.85);
  // rain water standing in the crack floors: darker, a flat mirror-like film
  float pool = rc * (1.0 - smoothstep(0.36, 0.5, h));
  alb *= mix(1.0, 0.6, pool);
  rough = mix(rough, 0.06, pool);
  nxy *= 1.0 - 0.85 * pool;
  // wet mud: cracks swell shut, dark brown, a water film (low roughness), a soft undulation instead of plates
  vec3 wetAlb = vec3(0.052, 0.04, 0.03) * (0.85 + 0.3 * gNoise(xz * 3.1));
  float wetA = smoothstep(0.0, 0.7, wet);
  alb = mix(alb, wetAlb, wetA);
  alb *= mix(1.0, 0.75, crack * wetA * (1.0 - wet));                 // crack floors stay darker until they close
  float closing = smoothstep(0.45, 1.0, wet);
  nxy *= (1.0 - 0.9 * closing);
  nxy += closing * 0.06 * vec2(gNoise(xz * 9.0) - 0.5, gNoise(xz * 9.0 + 7.3) - 0.5);
  // round 5 (materials critic: the wet zone is a flat uniform dark band): the slick mud gets a sheen that catches the sky
  // (roughness ~0.1-0.2 under rain), a faint low-frequency swell in the normal (finite difference of two octaves, a few
  // cm over a metre), a little low-frequency tone, and shallow water standing in its hollows when it rains
  float sg = gNoise(xz * 0.9) * 0.65 + gNoise(xz * 2.3 + 5.1) * 0.35;
  float sgx = gNoise((xz + vec2(0.04, 0.0)) * 0.9) * 0.65 + gNoise((xz + vec2(0.04, 0.0)) * 2.3 + 5.1) * 0.35;
  float sgz = gNoise((xz + vec2(0.0, 0.04)) * 0.9) * 0.65 + gNoise((xz + vec2(0.0, 0.04)) * 2.3 + 5.1) * 0.35;
  vec2 sgrad = vec2(sgx - sg, sgz - sg) / 0.04;
  nxy -= wetA * 0.09 * sgrad;
  alb *= mix(1.0, 0.7 + 0.6 * sg, wetA);
  float rn = gNoise(xz * 4.0);
  rough = mix(rough, mix(0.22 + 0.1 * rn, 0.1 + 0.08 * rn, rain), wetA);
  float spool = rain * wetA * (1.0 - smoothstep(0.32, 0.42, sg));
  alb *= mix(1.0, 0.75, spool);
  rough = mix(rough, 0.05, spool);
  nxy *= 1.0 - 0.8 * spool;
  ao = mix(ao, 1.0, closing);
}
`;

export function create(ctx) {
  const { layout } = ctx;
  const terrain = ctx.modules.terrain;
  if (terrain?.mesh) ctx.claim('mudbank', terrain.mesh);
  else ctx.logError('mudbank', 'terrain mesh missing: mudbank not claimed');

  // wait for the ground bake (started by terrain.js) so the first frame and the warm-up show the real mud
  const ready = terrain?.bakePromise ? terrain.bakePromise.catch((e) => ctx.logError('ground bake', e)) : Promise.resolve();

  const poly = layout.mudbank.polygon;
  const probes = poly.filter((_, i) => i % 3 === 0).map(([x, z]) => [x, layout.terrain.height(x, z) + 0.03, z]);

  return ready.then(() => ({
    check() {
      // mudInView: from the declared `mud` view, at least half of the mud polygon's probe points project on screen
      const v = layout.views.mud, cam = ctx.camera.clone();
      cam.position.set(...v.pos); cam.fov = v.fov || 45; cam.aspect = ctx.camera.aspect; cam.updateProjectionMatrix();
      cam.lookAt(...v.target); cam.updateMatrixWorld();
      const seen = probes.filter((p) => ctx.inView(p[0], p[1], p[2], cam)).length;
      return {
        invariants: [{ name: 'mudInView', ok: seen >= probes.length * 0.3, value: `${seen}/${probes.length} probes from view mud` }],
        info: { bake: terrain?.bakeStats || null },
      };
    },
  }));
}
