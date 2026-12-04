# Fiery or electric fringe along a shape's outline (Canvas 2D particles)

Read this when: a badge, logo, button or silhouette should burn, spark, smoke or grow a living fur of light along its
edge, in 2D, with thousands of particles and no WebGL.
Owner: scenewright-procedural. Related: `references/canvas-type.md` (curl field, mask emitters, Path2D batching, governor),
`recipes/stateless-vortex-particles.md` (GPU alternative).

## When to use
A shape given as an alpha mask (text, SVG, image of a logo drawn in code) with particles born on its edge. For
tens of thousands of particles or full-screen effects, move to the GPU recipe instead.

## Principle and why
- **Emitters from the mask edge:** blur the alpha slightly, take its gradient; pixels with a large gradient are the
  edge, the negative gradient is the outward normal. Store them with their gradient magnitude as weight, build a CDF,
  and pick spawn points by binary search: O(log n) per spawn and edges with crisp contrast spawn more.
- **Curl noise for motion:** a divergence-free field makes particles swirl like smoke or flame without clumping.
  Precompute it once as a tileable grid: white noise, separable box blur three times (close to a Gaussian), then
  `curl = (∂P/∂y, −∂P/∂x)`. Sample bilinearly, two octaves drifting at different speeds.
- **Two populations:** "pinned" particles move along the edge tangent and draw the outline; free particles leave
  along the normal and become the flame or fur. Together they read as a burning edge, either alone does not.
- **Batch drawing:** quantise each particle's alpha into a few levels and append its streak to one `Path2D` per level;
  then about one `stroke()` per level per frame with `lighter`.
- **Warm up** the simulation for a second before the first frame, so the fringe never starts empty.

## Minimal code
```js
function curlField(N, seed) {                              // tileable N×N curl of blurred noise
  let P = new Float32Array(N * N).map((_, i) => mulberry(seed + i));
  const blur = (src, dx, dy) => src.map((_, i) => {
    const x = i % N, y = (i / N) | 0; let s = 0;
    for (let k = -3; k <= 3; k++) s += src[((y + k * dy + N) % N) * N + (x + k * dx + N) % N];
    return s / 7;
  });
  for (let r = 0; r < 3; r++) P = blur(blur(P, 1, 0), 0, 1);
  const F = new Float32Array(N * N * 2), id = (x, y) => ((y + N) % N) * N + (x + N) % N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    F[2 * id(x, y)] = (P[id(x, y + 1)] - P[id(x, y - 1)]) * 0.5;
    F[2 * id(x, y) + 1] = -(P[id(x + 1, y)] - P[id(x - 1, y)]) * 0.5;
  }
  return F;
}
function mulberry(a) { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
function pickEmitter(cdf) {                               // cdf: cumulative edge weights, last = total
  const r = Math.random() * cdf.at(-1); let lo = 0, hi = cdf.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
  return lo;
}
// per frame: for each level L, paths[L] = new Path2D(); append moveTo/lineTo of streaks; then
// ctx.globalCompositeOperation = 'lighter'; for (L) { ctx.strokeStyle = colors[L]; ctx.stroke(paths[L]); }
```

## Knobs
Grid 128–256, blur radius 2–4, two octaves at 1× and 2.3× scale, 1–4 k particles, 4–6 alpha levels, life 0.5–2 s,
pinned share 20–40 %. A governor drops particle count when the average frame exceeds the budget.

## Cost
CPU-bound; GPU cost is a few strokes. Fine for a hero badge on an integrated-GPU laptop; scale the count with a
measured frame-time governor.

## Pitfalls
- One `beginPath/arc/fill` per particle, with a new `rgba(...)` string each time, is the classic slow 2D pattern.
- Integrate with real `dt` (clamped), not a fixed step per frame.
- The blurred mask must be built at the drawn size; scaling a small mask gives blocky emitters.
- Without the pinned population the shape dissolves into a cloud and the outline is lost.

## How to verify
Screenshot after warm-up: the outline is readable, flames leave along the normal, no clumping into lines. Count
`stroke()` calls per frame in a profile: a handful, not thousands.
