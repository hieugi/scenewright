# Damascus (pattern-welded) steel from its forging history

Read this when: a knife blade, a ring, a sword or a gun part should show pattern-welded steel: twisted stars,
ladder, raindrop or plain wavy layers, continuous across faces and bevels.
Owner: scenewright-materials. Related: `families-hard.md` §1 (metal), `closeup.md` §7 (box filter for layers),
`sawn-plank-wood.md` (the same "slice through a volume" idea for wood).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`materials/lib/19_damascus.glsl` (inverse map chain, monotone pair jitter, footprint from the tangential gradient,
etch values); code written for scenewright.

## When to use
Any visible pattern-welded steel. The pattern must come from a 3D layer field: drawing stripes in UV breaks at every
bevel and looks printed.

## Principle and why
- The billet is a stack of two steels: high-carbon (etches dark) and nickel-bearing (stays bright, ~45 % of a pair).
  The smith deforms it (twist, weld bars side by side, flatten, ladder or raindrop pushes), then grinds the shape
  **through** the deformed volume and etches. Every face is a slice of the same volume, so bands run on from face to
  bevel: a 3D field `L(p)` (layer coordinate in pairs) gives that for free.
- **Apply the forging history as inverse maps, last step first:** billet point → undo ladder/raindrop
  (`y · (1 − push)`) → bar k (`z − z_k`) → undo flattening (`(y / f, (z − z_k) · f)`) → undo twist (rotate the
  cross-section by `−θ`, `θ = ±2π · twist · x`, alternate sign per bar for chevrons) → stack:
  `L = (s + wave) / layer`. Each step is a simple coordinate change; together they produce stars, S-curves and
  ladders without drawing any of them.
- **Uneven pair thickness must stay monotone:** move each pair boundary by `j · (hash(i) − 0.5)` with `j < 1` and remap
  piecewise linearly, so layers never cross or vanish.
- **Footprint in pairs:** `w = footprint · |∇L|` along the surface (`fwidth(L)` in a shader). Box-filter the bright-layer
  pulse train over `w` (`closeup.md` §7): fine or grazing layers fade to mean grey instead of moiré.
- Etch: carbon layers ~15-20 µm deeper, dark oxide, rougher; nickel layers proud and buffed. Height for the normal,
  roughness and albedo all from the same filtered layer mask.

## Minimal code
```glsl
float damascusL(vec3 p, float layer, float twist, float flatten, float barW, float bars) {
  float k = clamp(floor(p.z / barW + 0.5 * bars), 0.0, bars - 1.0);  // bar index
  float zc = (k - 0.5 * (bars - 1.0)) * barW;
  vec2 c = vec2(p.y / flatten, (p.z - zc) * flatten);                // undo flattening
  float sg = mod(k, 2.0) > 0.5 ? -1.0 : 1.0;                         // alternate twist: chevrons
  float th = sg * 6.2831853 * twist * p.x;
  float s = cos(th) * c.x + sin(th) * c.y;                           // undo twist: stack axis
  float wave = 1.6 * layer * (fbm(vec2(p.x / 0.05, c.y / 0.035)) - 0.5);
  return (s + wave) / layer;
}
float L = damascusL(pBillet, 0.0012, 25.0, 0.6, 0.011, 3.0);        // metres: 1.2 mm pairs, 40 mm pitch
float w = max(fwidth(L), 1e-4);
float nickel = periodicBox(L, w, 0.45);                              // lighting stylized-look.js PERIODIC_BOX_GLSL
diffuseColor.rgb = mix(vec3(0.08, 0.08, 0.085), vec3(0.62, 0.62, 0.6), nickel);
roughnessFactor = mix(0.45, 0.22, nickel);
```
`pBillet`: object-space position in the billet frame (x along the blade, y thickness, z width).

## Knobs
- Pair thickness 0.3-2 mm; nickel share 0.35-0.55; wave 1-2 pairs over 20-50 mm; jitter 0.2.
- Twist pitch 1-4 bar sides (a bar survives while `2π · turns · side / √2` stays below ~4); 1-6 bars; flatten 0.4-1.
- Ladder: push `y` by `ladder · c³`, `c = 0.5 + 0.5·cos(2πx / period)`; raindrop: same with a hex lattice of dimples.

## Cost
Low to medium: a few noise calls; `fwidth` gives the footprint for free.

## Pitfalls
- `fwidth(L)` spikes at bar seams (L jumps between bars): clamp `w`, or compute the gradient with the bar index fixed.
- Non-monotone jitter: layers cross and pinch out into blobs.
- Pattern in UV: bands jump at bevels and spine.

## How to verify
Rotate the blade: bands run continuously over bevel and spine; the far view goes to an even grey, no moiré; changing
grind depth (offset `y`) changes the star shapes, as on a real twisted bar.
