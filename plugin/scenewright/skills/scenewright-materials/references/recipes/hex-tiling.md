# Hex-tiling: a baked tile that stops repeating

Read this when: a floor, wall, terrain or large panel shows the same knot, crack or stain in a visible grid, the
repeat shows from a distance or at a grazing angle, and the material is one baked tile sampled many times.
Owner: scenewright-materials. Related: `bake-and-shade.md` §1 (anti-tiling at a tiny scale), `noise-patterns.md`,
`closeup.md` (detail by pixel footprint).
Source: method from Morten S. Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 11(3), 2022; squared, renormalised
weights and separate trim masks as in shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills),
`material-sampling.md`. Code written for scenewright and checked with `scenewright-director` `scripts/glsl-check.mjs`.

## When to use
One code-baked tile (`bake-and-shade.md`) covers an area many times its size: planks, stone, plaster, sand, bark,
brushed metal sheets. Not for patterns that must stay regular (bricks, tiles with grout): those keep the grid, and
only their per-cell colour varies.

## Principle and why
- Lay a **triangle lattice** over the surface. Each lattice vertex gets its own random offset and rotation of the tile;
  a pixel blends the three samples of its triangle by barycentric weight. Neighbouring triangles share two vertices,
  so the blend is continuous everywhere: no seams, and no repeat period.
- **Square the weights and renormalise** (`sharp = 2`): a plain linear blend of three samples averages contrast away
  and the surface looks washed out in the middle of each triangle.
- **Rotate the derivatives with the uv** and sample with `textureGrad`, taking `dFdx`/`dFdy` once before any branch:
  the random offsets would otherwise break the mip choice at triangle edges (a sparkle of wrong mips).
- Normal maps: rotate each sample's tangent-space `xy` back by the inverse rotation before blending, or the light
  direction changes per triangle.
- Keep **trim, lettering, joints and placed stains** in their own unscrambled coordinates and mask them over the
  hex-tiled base; scrambling them is what makes a hex-tiled panel look wrong.

## Minimal code
```glsl
// hash22u: integer hash, 2 in, 2 out in [0,1) (recipes/README.md helpers)
void triGrid(vec2 uv, out vec3 w, out ivec2 v0, out ivec2 v1, out ivec2 v2) {
  vec2 s = vec2(uv.x - 0.57735027 * uv.y, 1.15470054 * uv.y);   // skew: equilateral triangles -> unit squares
  ivec2 b = ivec2(floor(s)); vec2 f = fract(s); float z = 1.0 - f.x - f.y;
  if (z > 0.0) { w = vec3(z, f.y, f.x); v0 = b; v1 = b + ivec2(0, 1); v2 = b + ivec2(1, 0); }
  else { w = vec3(-z, 1.0 - f.y, 1.0 - f.x); v0 = b + ivec2(1, 1); v1 = b + ivec2(1, 0); v2 = b + ivec2(0, 1); }
}
vec4 hexSample(sampler2D t, vec2 uv, ivec2 v, vec2 dx, vec2 dy, float rot, out mat2 R) {
  vec2 h = hash22u(v); float a = 6.2831853 * rot * (h.x - 0.5);
  R = mat2(cos(a), sin(a), -sin(a), cos(a));
  return textureGrad(t, R * uv + h * 7.31, R * dx, R * dy);
}
vec4 hexTile(sampler2D t, vec2 uv, float cellsPerRepeat, float rot, float sharp) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);                       // before any branch
  vec3 w; ivec2 v0, v1, v2; triGrid(uv * cellsPerRepeat, w, v0, v1, v2);
  mat2 R0, R1, R2;
  vec4 c0 = hexSample(t, uv, v0, dx, dy, rot, R0), c1 = hexSample(t, uv, v1, dx, dy, rot, R1);
  vec4 c2 = hexSample(t, uv, v2, dx, dy, rot, R2);
  w = pow(w, vec3(sharp)); w /= w.x + w.y + w.z;
  return c0 * w.x + c1 * w.y + c2 * w.z;
}
// Three.js: in onBeforeCompile replace `#include <map_fragment>` with
// `diffuseColor *= hexTile(map, vMapUv, 2.0, 0.25, 2.0);` and verify that replace() matched.
```

## Knobs
`cellsPerRepeat` 1.5–3 (lattice cells per tile repeat: smaller cells hide more, blend more); `rot` 0 for grain that
must keep a direction (planks, brushed metal), 0.1–1 for isotropic stone and sand; `sharp` 1.5–3.

## Cost
Medium: three texture fetches per map instead of one. With colour, normal and roughness that is nine; reuse `R` and
the offsets of each vertex for all maps, and drop to one fetch for maps that do not show the repeat (roughness).

## Pitfalls
- **Derivatives inside the per-vertex function or a branch:** undefined in non-uniform control flow.
- **Rotation on directional grain:** planks turn crosswise inside a board. Keep `rot = 0` there.
- **A tile with one strong feature** (a single big knot): hex-tiling scatters it but it still recurs; bake the tile
  with many small features and place large ones as separate decals.
- Mixing colour in sRGB: blend after decoding (Three.js decodes `map` before `map_fragment`, so the replace above is
  linear).

## How to verify
`?hex=0|1` toggle. Wide shot of the full surface at a grazing angle: the grid of repeats is gone with `hex=1`.
Close-up at triangle edges with a moving camera: no seam and no mip sparkle. Lookdev room under the three rigs for
contrast against `hex=0` (no washed-out patches).
