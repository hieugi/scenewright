# Metallic flake paint under a clear coat

Read this when: car paint, a metallic bike frame, a glitter phone case, metallic nail polish or a speedboat hull should
sparkle with flakes that move with the view under a smooth glossy coat.
Owner: scenewright-materials. Related: `layered.md` §2 (clearcoat), `closeup.md` §3 (sparkle when zooming out),
`families-hard.md` §1 (painted metal).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`metals/lib/03_metallic_flake_clearcoat_car_paint.glsl` (`sampleFlakeLayer`: object-space 3D cells, per-flake tilt,
fade to the mean below a pixel, the two layer scales and tilts); code written for scenewright.

## When to use
Close and mid shots of metallic or pearl paint. Far away the flakes are unresolved: plain paint with a slightly rougher
base and a clear coat is right (the fade below does this for you).

## Principle and why
- Metallic paint is a base coat full of aluminium platelets (10-50 µm), each **tilted a little at random**, under a
  smooth clear coat. Each flake mirrors the light at its own angle, so a few light up and they change as you move.
- **Cells in object space, 3D** (Voronoi of the local position × flakes per unit), not UV: no seams or stretching on a
  car body, and flakes stay put when the object moves.
- **Per flake, a tilted normal:** `n = normalize(N + T·tx + B·ty)`, `(tx, ty)` = hashed in ± spread.
- **Fade to the mean below a pixel.** With `fw = length(fwidth(q))` (cells per pixel), `k = 1 − smoothstep(0.28, 1.55,
  fw)`; `normal = mix(N, n, k)`. Unresolved flakes become sparkle noise and flicker while orbiting; their average effect
  is a broader highlight, so raise the base roughness by about the tilt spread as `k` falls.
- **Two separate normals in Three.js.** `MeshPhysicalMaterial` lights the clear coat with `clearcoatNormal`, independent
  of `normal`. Perturb only `normal` with the flakes and leave the coat smooth (or give it orange peel through
  `clearcoatNormalMap`): flakes glitter under a mirror-sharp coat, which is the look.
- Two layers at different scales (in the study ~150 and ~300 cells per unit, tilt 0.24 and 0.32) avoid a uniform grain.

## Minimal code
```glsl
// onBeforeCompile, after #include <normal_fragment_maps>; vObjPos = object-space position (varying)
vec3 flakeNormal(vec3 q, vec3 N, vec3 T, vec3 B, float spread, out float k) {
  vec3 c = floor(q), f = fract(q), best = vec3(0.5); float d1 = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z), h = hash33u(c + o);                 // integer (PCG) hash, closeup.md §10
    vec3 r = o + 0.14 + 0.72 * h - f; float d = dot(r, r);
    if (d < d1) { d1 = d; best = h; }
  }
  k = 1.0 - smoothstep(0.28, 1.55, length(fwidth(q)));
  vec2 t = (best.xy * 2.0 - 1.0) * spread;
  return normalize(mix(N, normalize(N + T * t.x + B * t.y), k));
}
float k1, k2;
vec3 n1 = flakeNormal(vObjPos * 150.0, normal, tbnT, tbnB, 0.24, k1);
normal = normalize(n1 + flakeNormal(vObjPos * 300.0 + 3.7, normal, tbnT, tbnB, 0.32, k2) - normal);
roughnessFactor = mix(roughnessFactor + 0.12, roughnessFactor, k1);   // unresolved flakes -> broader lobe
```
`tbnT`, `tbnB`: any tangent frame around `normal` (no UVs needed: build one from `normal` and a fixed axis).

## Knobs
- Flake density: cells per unit = (object size in m / flake size); 150-300 per metre of a 1:1 car looks right at
  medium distance; spread 0.15 (fine silver) to 0.35 (coarse glitter).
- Base: metalness 0.3-0.7 with paint-coloured albedo, roughness 0.3-0.45; coat `clearcoat` 1, `clearcoatRoughness`
  0.02-0.06.
- Flop: lighten the base colour face-on and darken it at grazing angles (`mix(dark, light, pow(dot(N, V), 0.5))`).

## Cost
Medium: 27 cells per layer per pixel, two layers. Light profile: one layer, or only on the hero object.

## Pitfalls
- Flakes in UV space: seams and stretched flakes across panels.
- Flake normal fed into the clear coat too: the whole coat looks crumpled.
- No fade: the far car is a field of flicker (check with `scripts/flicker.mjs`).
- `fract(sin)` hashes stripe on some GPUs (`closeup.md` §10).

## How to verify
Turntable under the product rig: individual flakes switch on and off as it turns, the coat reflection stays sharp, and
the far frames show no flicker.
