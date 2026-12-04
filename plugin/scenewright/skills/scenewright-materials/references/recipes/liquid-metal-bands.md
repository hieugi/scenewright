# Liquid metal for a UI surface: a reflected environment through the shape's normals

Read this when: a button, badge, logo plate or hero strip should look like polished or poured chrome that flows a
little, dents under the pointer and ripples on click. A **stylized 2D effect for small screen areas**, not lit 3D metal.
Owner: scenewright-materials. Related: `physical-values.md` (real metal F0), `closeup.md` §7 (thin lines and aliasing);
`scenewright-procedural` `references/canvas-type.md` (Canvas 2D buffers).

## When to use
Flat UI drawn in Canvas 2D or a full-screen quad, where the user wants "chrome" or "liquid metal" rather than a lit
object. For metal in a lit 3D scene use metalness 1, measured F0 and an environment (`physical-values.md`, `scenewright-lighting`).

## Principle and why
- **Chrome is a picture of its surroundings.** It reads as metal only when everything visible is one coherent
  environment reflected through the surface normals: bright sky above a **sharp dark horizon**, darker ground below,
  hot highlights, and dark rims where the normal turns away. Curvature squeezes that picture toward the edges.
- **Why the parallel-contour method failed:** stacked spectral bands `tone(fract(V))` read as op-art or an oil film,
  and a pointer dent made the bands run along the shape (demo 11: the user said the button "does not look like metal").
- **Shape:** capsule normals, analytic: closest point on the spine, `n0 = (dx/R, y/R, √(1 − (r/R)²))`.
- **Liquid:** a small bump height `b` (three slow sines) plus a Gaussian dent at the pointer and a decaying ring on
  click; tilt the normal by `∇b · n0.z` so the silhouette stays round. Nothing scrolls; the reflection bends.
- **View:** a mild perspective `v = normalize(x/f, y/f, −1)`, or the reflection is identical along the whole pill.
- **Environment** (code-built night studio): sky from white at the horizon to slate at the zenith, a narrow warm
  lantern spot, the ground dark at the line and brightening with a cubic ramp toward a warm floor, near-black behind
  the viewer (this gives the dark rims, no extra Fresnel term), two hot dots that clip to white. Multiply by a gold
  tint, soft shoulder above 0.8, then sRGB.
- **Dispersion** only on the horizon line: shift the R and B thresholds by ±0.6 of the pixel footprint (≤ 1 px colour).

## Minimal code
```js
function env(r) {                       // r: reflected ray; returns linear rgb before the tint
  const H = -0.77;                      // horizon just under the label on a hemicylinder
  if (r[2] < -0.05) { const k = smooth(-0.05, -0.6, r[2]); return mix(sky(r), [0.02, 0.02, 0.025], k); }
  let c = r[1] > H ? sky(r) : ground((H - r[1]) / (1 + H));       // ground(s): dark, then s**3 toward warm
  c = add(c, scale([1, 0.75, 0.45], Math.exp(55 * (dot(r, LANTERN) - 1))));
  for (const s of HOT) { const d = dot(r, s); if (d > 0.985) c = add(c, Math.exp(600 * (d - 1))); }
  return c;
}
// per pixel of a small buffer: n = capsuleNormal(x, y) tilted by bumpGrad(x, y, t, pointer)
// v = norm([x / 380, y / 380, -1]); r = sub(v, scale(n, 2 * dot(v, n))); px = shoulder(mul(env(r), GOLD))
// horizon antialias: footprint = |r.y - r.y(neighbour)|; line = smoothstep over ±footprint / 2
```

## Knobs
Drift amplitude 0.4–0.8 px (above ~1.5 px the horizon wobbles like a blob); dent ~7 px deep, σ ~15 px; ring 85 px/s,
life ~1 s. Lantern spot exponent ~55; hot dots 500–650. Gold tint (1, 0.84, 0.61) for a warm page, neutral for steel.

## Cost
About 4.5 ms per paint of a 200 × 54 buffer on a software-rendered VM; repaint at 15 Hz idle and 30 Hz on hover,
evaluate the bump gradient every 2 px and interpolate. Upscale the buffer smoothly; never full screen at this cost.

## Pitfalls
- A fast ground ramp (`s^0.8`) over a thin ground band reads as a flat caramel fill: use a cubic ramp.
- A broad lantern spot (`exp(26·…)`) smears into an orange stripe along the body.
- `Math.hypot` and `asin` per pixel doubled the cost; plain `sqrt` and thresholds on `r.y` itself are enough.
- Per-row gradients instead of per-pixel shading undersample the curvature and stripe (demo 11 round 1).
- Contour bands of any kind (the old method): they never read as a reflection.

## How to verify
4× crop at idle and with the pointer on the button: one horizon line, dark rims, hot dots; the dent bends the horizon
locally and no bands appear. Label legible on top. Reduced motion: no drift, the dent still follows the pointer.
