# Ray-marched props, one per cell: infinite trees and houses at O(1) per step, streamed by a toroidal chunk cache

Read this when: a ray-marched (or SDF) world must show endless scattered props (trees, rocks, houses) over a
heightfield, and marching a union of all props is too slow; or chunks must stream into GPU textures without stalls.
Owner: scenewright-procedural. Related: `../raymarch.md` (cost, tiers, fireflies), `../worldgen.md` §6 and §9 (which prop goes
in which cell, stamping), `dungeon-rooms.md` (same chunk format).

## When to use
Top-down or third-person worlds drawn by a full-screen ray march: heightfield ground plus SDF props. Not for meshes
in a rasterizer (use instancing, `../geometry.md` §6).

## Principle and why
- **One prop per cell** (4 m), stored in two RGBA textures, one texel per cell: A = (offset x, offset z, base y,
  type) as RGBA16F, B = (rotation, scale/2, seed, palette) as RGBA8. Type 0 = empty. *Why:* the march looks up only
  the cell the ray is in, so the cost per step does not depend on how many props exist.
- **March only the current cell's SDF, and never step past the cell border:** step = min(prop SDF, ground estimate,
  `cellExit`), where `cellExit` is the DDA distance along the ray to the next cell wall (+0.02). *Why:* the prop in
  the next cell is unknown to this step; clamping at the wall guarantees the ray enters each cell and tests its prop.
  Props must fit in their cell (jitter only by the room left, `worldgen.md` §6); larger ones are stamped into every
  cell they overlap.
- **Above the prop ceiling** (height above ground > tallest prop) skip props and take big steps.
- **Heightfield hit refined by bisection:** when the ray goes below the ground, bisect between the last two `t`
  values ~5 times, with `eps = 0.0016·t + 0.003`. *Why:* the ground step is only an estimate (`above·0.5`); bisection
  removes the stair-step banding at grazing angles for 5 cheap texture reads, and eps ∝ t keeps far pixels stable.
- **Toroidal chunk cache:** world textures of S × S chunks with REPEAT wrap; chunk (cx, cz) lives in slot
  `(cx mod S, cz mod S)`, and the shader samples by **world xz** directly (`(xz + 0.5) / TEX`). Each frame list the
  missing chunks around the player, sort nearest first, upload at most ~2 chunks with `texSubImage2D`. *Why:* moving
  never shifts or copies textures; only the new edge row is written, nearest first, so the ground under the player is
  never missing and no frame stalls on a burst of uploads.

## Minimal code
```glsl
float cellExit(vec2 xz, vec2 dir) {               // distance along the ray to the next cell wall
  vec2 f = fract(xz / CELL);
  vec2 e = mix(f, 1.0 - f, step(0.0, dir)) * CELL / (abs(dir) + 1e-5);
  return min(e.x, e.y) + 0.02;
}
for (int i = 0; i < MARCH_STEPS; i++) {
  vec3 p = ro + rd * t; float above = p.y - hAt(p.xz), eps = 0.0016 * t + 0.003;
  if (above < eps) { float a = tPrev, b = t;        // bisection on the heightfield
    for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); vec3 q = ro + rd * m;
      if (q.y - hAt(q.xz) < eps) b = m; else a = m; }
    hit = ground(b); break; }
  float d = (above - PROP_HMAX) * 0.5 + 0.35;      // above every prop: skip cells
  if (above < PROP_HMAX) {
    ivec2 cell = ivec2(floor(p.xz / CELL));
    if (cell != last) { last = cell; has = cellProp(cell, pr); }  // texelFetch(uPropA, cell & (CELLS - 1), 0)
    d = above * 0.5;
    if (has) { float dp = propSdf(toProp(p, pr), pr) * pr.scale; if (dp < eps) { hit = prop(t, pr); break; } d = min(d, dp); }
    d = min(d, cellExit(p.xz, rd.xz));
  }
  tPrev = t; t += max(d, 0.02); if (t > tMax) break;
}
```
```js
const si = (((cz % S) + S) % S) * S + (((cx % S) + S) % S);  // slot; skip if slots[si] already holds (cx, cz)
missing.sort((a, b) => a.d - b.d); for (const m of missing.slice(0, 2)) upload(world.chunk(m.cx, m.cz), m.si);
```

## Knobs
Cell 3–6 m; chunk 32 m; cache 256 m (8 × 8 chunks, view radius ≤ ~110 m); uploads 1–3 chunks per frame; bisection
4–6 steps; eps slope 0.001–0.003; prop ceiling = tallest prop + margin; shadow rays use the same cell clamp.

## Cost
Medium: one texelFetch pair per new cell, one SDF per step; total cost is set by steps, not prop count. Uploads:
2 × (5 textures of 32² texels) per frame at most.

## Pitfalls
- A prop wider than its cell is cut flat at the cell wall: shrink the jitter or stamp it into the neighbours.
- `cellExit` without the +0.02 nudge lands exactly on the wall and loops in the same cell.
- Prop textures with LINEAR filtering blend two props' data: NEAREST (and texelFetch) for prop textures.
- View radius larger than half the cache wraps around: far terrain shows the chunk from the other side.
- Uploading every missing chunk at once (teleport, respawn) stalls a frame: keep the budget, show fog until filled.
- Shader `cell & (CELLS - 1)` needs a power-of-two cell count per texture.

## How to verify
Plant a test row of props across cell borders and view at grazing angles: no cut-off halves, no banding on the ground.
Move the camera through a 10 × 10 prop field and a 1 000 × 1 000 one: same frame time. Walk in a straight line and
log uploads per frame: never above the budget, nearest chunk first, no frame spike.
