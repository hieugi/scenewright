# Hierarchical cracks: younger cracks that stop on older ones

Read this when: drying mud, a dry lake bed, crazed glaze, alligatored paint, cracked varnish or a crème brûlée top needs
a crack network that formed over time, not one Voronoi grid.
Owner: scenewright-materials. Related: `noise-patterns.md` §2 (border distance), `weathering.md` §3 (paint),
`crackle-under-glaze.md` (cracks inside a clear layer), `closeup.md` §12 (cracks thinner than a pixel).
Source: generation scheme adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`sculpt/lib/04_mudcrack.glsl`; code written for scenewright (`templates/matcore.js` `hierCracks`, `voronoiEdge`).

## When to use
Any crack network where more than one crack size is visible. One size only (a single craze over new glaze): one
Voronoi border with even width is enough.

## Principle and why
- Shrinkage cracks form in order. A coarse polygon network opens first and runs through the whole layer; each plate
  keeps shrinking and splits again, and **every new crack runs until it meets an older one**: T-junctions near 90°,
  never X crossings. A single Voronoi has only 120° Y-junctions and reads as "cells", not "cracked".
- Generation n+1 is a Voronoi `genScale` times finer, **reseeded per generation-n cell** (seed from that cell's id), so
  its cracks do not continue across the older crack.
- **Clamp the younger border distance by the older one**: `e(n+1) = min(e(n+1), e(n))`. On an older border the young
  field is pinned to 0, so the jump of the reseeded pattern happens exactly where the older, wider, deeper crack already
  cuts, and is hidden. Without the clamp the jump shows as offset stubs along every old crack.
- Each generation is narrower and shallower (width and depth × 0.55 per generation): old cracks reach the substrate,
  young ones only the skin. Depth is the deepest cut: `max(D(n) · open(n))`.
- Part of the youngest cracks are still closed (width × a noise mask), so some end in nothing, as real ones do.
- Use the **true distance to the cell border**, not `f2 − f1`: the latter swells at cell corners into triangles.
- Mud plates dish as the top dries faster: edges lift slightly (`curl · exp(−e / 0.08 cell)`) and catch light.

## Minimal code
```js
import { hierCracks, bakeSurface, mix3 } from './matcore.js';
const mud = bakeSurface((u, v) => {
  const c = hierCracks(u, v, { per: 4, gens: 3, genScale: 2.5, width: 0.03, softness: 0.5, curl: 0.15, seed: 7 });
  const floor = c.crack > 0.6 ? 1 : 0;                         // gen-1 floors show the darker, damp substrate
  return { albedo: mix3([0.32, 0.24, 0.16], [0.13, 0.1, 0.07], Math.max(c.crack, floor * 0.5)),
           height: 0.5 + 0.5 * c.height, rough: 0.9 + 0.08 * c.crack };
}, 1024, { bumpStrength: 6 });
```
On the GPU (live, not baked): port `voronoiEdge` and loop `for g < 3`, multiplying the cell count by `genScale`,
adding `hash(cellId)` to the seed and taking `e = min(e, ePrev)` each round.

## Knobs
- `per` generation-1 plates per tile (integer: tiles seamlessly); `genScale` 2-3; `gens` 2 (paint, glaze) or 3 (mud).
- `width` 0.02-0.04 cell; `falloff` [0.55, 0.55]; `softness` 0 = V groove (glaze, varnish), 0.5 = flat floor (mud).
- `warp` ≤ 0.3 bends the cracks; `widthVar` 0.35 varies width along a crack; `young` 0..1 closes part of the finest.
- Per material: mud = 3 gens, deep, `curl` 0.1-0.2; crazed glaze = 2 gens, hairline depth, colour by stain soaked into
  the cracks; alligatored paint = 2 gens, floor shows primer or wood; crème brûlée = 1-2 gens, wide, amber darker at the
  crack rims.

## Cost
Baked: low at runtime (one texture set). Baking: about 16 µs per texel on one CPU core (1024² ≈ 17 s), so bake 512² in a
Web Worker (`bake-and-shade.md` §3) or on the GPU. Live in a shader: 3 × 25 cell visits per pixel, medium; only on a
small screen area.

## Pitfalls
- `warp` above ~0.3 folds the domain: crack widths balloon into blobs.
- Equal width for every generation reads as one grid again; the ratio is the whole effect.
- Cracks only in albedo look painted: put them in height, roughness and AO (`bakeSurface` cavity AO does the floors).
- Hairline cracks thinner than a pixel shimmer or vanish: keep their energy (`closeup.md` §12).

## How to verify
Tile the texture 2×2: no seam. Count junctions in a close render: mostly T-junctions, no X crossings between cracks of
different widths. `node --test tests/matcore.test.mjs` (tiling, depth by generation, no jump across older borders).
