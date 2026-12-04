# Satin weave: long floats, scattered tie points

Read this when: silk, satin, a ribbon, a lining, a cushion or a kimono needs the smooth, directional shine of satin
rather than the checkerboard of a plain weave.
Owner: scenewright-materials. Related: `noise-patterns.md` §5 (plain weave), `families-organic.md` §5 (fabric), `layered.md` §3
(sheen) and §5 (anisotropy), `closeup.md` §7 (periodic patterns at a distance).

## When to use
Glossy fabric where one thread system dominates the face. Plain weave = matte linen and cotton; twill = denim
diagonals; satin = long smooth floats with almost no visible structure.

## Principle and why
- In an `N`-end satin each warp thread passes over `N − 1` weft threads and under one. The single tie point moves by a
  **step `s`** from one warp to the next. `s` must share no factor with `N` and must not be 1 or `N − 1`, otherwise
  the tie points line up into a twill diagonal. Smallest satin: `N = 5`, `s = 2` or 3; `N = 8`, `s = 3` or 5.
- Because the tie points are scattered, the face is almost all warp floats running one way: the highlight is long and
  anisotropic **along the floats**. That, not the colour, is what reads as satin.
- Floats bulge between tie points and dip at them; the dip is where the light breaks into fine sparkle.

## Minimal code
```glsl
const float N = 5.0, STEP = 2.0;
// uv in thread units (1 = one thread). Returns height 0..1; isWeft tells which thread is on top.
float satinHeight(vec2 uv, out float isWeft) {
  vec2 c = floor(uv), f = fract(uv);
  float tie = mod(c.y - c.x * STEP, N);                 // 0 at this warp's tie row
  isWeft = tie == 0.0 ? 1.0 : 0.0;
  float across = sin(3.14159 * f.x);                    // round thread profile
  // distance (in rows) to the nearest tie point along this warp, for the float bulge
  float toTie = min(tie + f.y, N - tie - f.y);
  float bulge = smoothstep(0.0, 1.2, toTie);
  return isWeft > 0.5 ? 0.55 * sin(3.14159 * f.y) : across * (0.6 + 0.4 * bulge);
}
```
Normal from the height (finite differences); anisotropy direction = warp direction; tie points get roughness +0.1.

## Knobs
- Thread count: silk satin 100–200 threads per cm (texture far finer than a pixel at room scale, so the weave is mostly
  felt through anisotropy); a ribbon close up 20–60 per cm.
- `anisotropy` 0.5–0.8 along the warp; roughness 0.25–0.45 on floats; sheen colour near the base colour (`layered.md` §3).
- Thread slub: fbm along the thread axis, ±5 % height; colour shift ±3 % between warp and weft for shot silk.

## Cost
Low: a few floor/mod/sin per pixel. Bake to a tile when used on many objects.

## Pitfalls
- `STEP = 1`: twill diagonals, not satin. Check the tie layout on a 10 × 10 thread printout before shading.
- Weave finer than a pixel aliases into moire; fade the height to its average by footprint (`closeup.md` §7) and keep only
  the anisotropic highlight at distance.
- Satin without folds looks like plastic sheet: the shine needs curvature (geometry, `scenewright-procedural`).
- Set the thread size in metres (≈ 1 mm); a sub-pixel weave shows nothing. At 1–3 m the visible cue is the sheen
  band along the threads that moves with the view, plus thicker thread streaks of ~1 cm (demo 11 lanterns).

## How to verify
Close-up tile: tie points scattered, no diagonal; lookdev rig with a strip light: highlight stretches along the warp and
rotates with the fabric; at room distance no moire in a slow orbit.
