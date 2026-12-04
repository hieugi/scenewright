# East Asian curved roof (hip roof with swept-up corners)

Read this when: a temple, pagoda, gate, pavilion or tea house needs a curved tiled roof whose eave corners lift.
Owner: scenewright-procedural. Related: `references/geometry.md` §3 (hard-surface builder), `scenewright-materials`
`references/recipes/sawn-plank-wood.md`, `scenewright-materials` `references/families-hard.md` (tiles).

## When to use
Any roof whose silhouette must read as "East Asian" from a distance: the slope sags (concave) and only the corners
sweep up. One function gives the top surface; underside and fascia come from the same function, so it stays one
watertight shape at any grid size.

## Principle and why
- Put the footprint in `u, v ∈ [-1, 1]`. Distance from the ridge is **Chebyshev**, `t = max(ax, az)`, so the four slopes
  meet along straight hips; a hip-and-ridge roof shortens the ridge by remapping `ax` past a ridge half-length.
- Base slope `H·(1 − t)^p` with `p > 1` sags; `p = 1` is a flat pyramid and reads as a tent.
- **Uplift is weighted by `corner = min(ax, az)`**, which is near 1 only where two eaves meet. Lifting the whole eave
  evenly turns the roof into a dish or a hat brim; lifting only corners is what the eye reads as the style.
- A small share of lift along the full eave (`base`) keeps the edge line from looking dead straight between corners.

## Minimal code
```js
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// o = { H, p, L, t0, q, base, ridge }; returns height above the eave plane at footprint point (u, v)
function roofY(u, v, o) {
  const ax = Math.max(0, (Math.abs(u) - o.ridge) / (1 - o.ridge)), az = Math.abs(v);
  const t = Math.max(ax, az), corner = Math.min(ax, az);
  const sag = o.H * Math.pow(1 - t, o.p);
  const lift = o.L * o.H * ss(o.t0, 1, t) * (o.base + (1 - o.base) * Math.pow(corner, o.q));
  return sag + lift;
}
function roofGeometry(w, d, o, nu = 48, nv = 32, thick = 0.08) {
  const top = [], bot = [], uv = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu * 2 - 1, v = j / nv * 2 - 1, y = roofY(u, v, o);
    top.push(u * w / 2, y, v * d / 2); bot.push(u * w / 2, y - thick, v * d / 2);
    uv.push(i / nu, Math.max(Math.abs(u), Math.abs(v)));     // v runs down the slope: tile rows follow the eave
  }
  return { top, bot, uv }; // index both grids, flip the bottom winding, stitch the border ring as a fascia strip
}
```

## Knobs
- `p` 1.2–1.8 (sag), `L` 0.15–0.4 of `H` (corner lift), `t0` 0.6–0.8 (where lift starts), `q` 2–4 (how tightly lift
  hugs the corner; below 2 the lift spreads along the eave and the dish look returns), `base` 0–0.25, `ridge` 0–0.5
  (0 = pyramid, larger = long ridge). Tune all in the scene's check rounds against reference photos of the specific
  building type; temple, castle and pavilion roofs differ.
- Stacked tiers (pagoda): same function, each tier scaled down 10–20 % and raised by its wall height.

## Cost
Low: about 1.5 k vertices per tier, built once at load. Tiles as a normal/roughness pattern in the material, not
per-tile geometry, unless the camera comes within a few metres.

## Pitfalls
- Even uplift along the eave (no corner weight) gives the dish look; lift too large near `t = 1` folds triangles over
  at the corner: check that top-surface normals keep `y > 0`.
- UVs from world `x, z` make tile rows run straight across the hips; use the Chebyshev `t` as the down-slope coordinate.
- Compute normals after stitching; a separate top and bottom without the fascia ring leaves a see-through edge.
- Ridge and hip caps are separate swept profiles along the crease lines (`geometry.md` §7), not part of the surface.
- The Chebyshev `max` makes a hard crease along each hip: a smooth-shaded grid cell straddling it shows dark speckles
  and small notches at the eave. Put grid lines on the diagonals (or split vertices there) and cover them with the hip cap.

## How to verify
Clay render (`scenewright-lighting` `?clay=1`) from a low 3/4 view and from the side: corners rise, the middle of the eave stays
nearly straight, no dark folded triangles at corners. Compare the silhouette against two reference photos of the
building type, at the size the roof occupies in the final camera.
