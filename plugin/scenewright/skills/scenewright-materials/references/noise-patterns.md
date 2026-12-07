# Seamless noise and basic patterns

Read this when: a material needs seamless noise, Voronoi, masks or patterns, or licensed noise sources.

Contents
1. Seamless (tileable) noise
2. Voronoi and what follows from it
3. Masks: scratches, rust, mottling
4. Man-made patterns: brick grid, planks, painted lines
5. Natural patterns: wood grain, strata, weave, fibres
6. Sample recipes from abyssal-garden
7. Hue rotation without leaving the palette's brightness
8. Contour and stripe lines of even width
9. Recipes for specific patterns

Building blocks only; full recipes are in `families-hard.md` and `families-organic.md`. CPU versions:
`templates/matcore.js`; GLSL: `templates/pbr-bake.js` (`GLSL_NOISE`).

---

## 1. Seamless (tileable) noise

For seamless repeats, **every noise function takes a period `per`** and hashes `mod(cell, per)`.

- **Licensed sources** if you copy instead of writing: psrdnoise (Gustavson & McEwan, MIT; periodic, analytic gradients
  for normals without extra samples), Ashima/stegu webgl-noise (MIT), MaterialX `mx_noise.glsl` (Apache-2.0; behind TSL's
  `mx_noise_*`). **Not lygia**: its Prosperity 3.0 licence forbids commercial use. Credit copied code at the top of the
  file.
- **Hash:** integer PCG3D (`uvec3`) is best on the GPU; `fract(sin)` is cheaper but streaks on some GPUs; Dave Hoskins'
  `fract(p*.1031)` (used by abyssal) is good enough.
- **Gradient noise** with the quintic fade `f³(6f² - 15f + 10)` for continuous derivatives and smooth normals.
- **fbm:** each octave doubles the frequency **and** the period; normalise to [0,1] around 0.5.
- **Domain warp** `p + k·fbm(p + offset)` with noise of the same period, or edges will not match.
- **Frequency must be an integer multiple of the period:** `per = round(tile_m × frequency)`; a non-integer tweak shows
  the seam.

Check: column 0 matches column `w` (`tests/matcore.test.mjs`).

## 2. Voronoi

Return `(F1, F2, id1, id2)`: `F1` → pits, pebbles, scales, drops; `F2 - F1` → cell borders (cracks, veins, dried mud,
cheese strands); `id` → per-cell colour.

Variants: **stretched** coordinates (× `(20, 11)`) for paint flakes along one direction; **low jitter** (0.3-0.5) for
regular honeycomb or scales, **high jitter** (0.9-1) for natural cells; **threshold on `id`** to switch only some cells on
(sparse pits: `step(0.62, id)`).

**Border distance for even lines:** `F2 − F1` is not a distance; crack and joint widths swell at cell corners. For lines
of even width use the distance to the bisector of the nearest site and each neighbour (`matcore.js` `voronoiEdge`).

**Several generations (cracks, plates, crazing):** real crack networks form in order, and a younger crack stops on an
older one (T-junctions), which one Voronoi (only 120° Y-junctions) cannot show. Make generation n+1 finer, **reseed it
per generation-n cell**, and clamp its border distance by the older one, `e(n+1) = min(e(n+1), e(n))`, so the reseed
jump falls inside the older, wider crack; each generation narrower and shallower (× 0.55). Scheme from glsl-studies
(Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies) `sculpt/lib/04_mudcrack.glsl`; CPU bake:
`matcore.js` `hierCracks`; recipe `recipes/hierarchical-cracks.md`.

## 3. Masks

- **Scratches:** a cell grid, each cell a short segment at `base ± spread`, small width, on/off by hash. Two direction
  families read as wiping scratches; one family as brushed metal.
- **Rust:** `smoothstep(th, th + 0.14, fbm_low + (fbm_high - 0.5)*0.3) * (0.5 + 0.5*fbm_high)`: soft grainy patches.
- **Mottling:** low-frequency fbm at ±5-10 % brightness multiplied into albedo. Nearly every real material has it;
  without it a surface looks like printed plastic.
- **Zone mask:** `smoothstep(0.58, 0.82, low-frequency fbm)`; multiply every damage mask by it so damage **clusters**
  (`weathering.md` §1).

## 4. Man-made patterns

**Brick grid:** `row = floor(v·rows)`, odd rows offset `u += 0.5·mod(row, 2)`; `cell = floor((u, v)·(cols, rows))`,
`f = fract(...)`; **distance to the edge in metres** `min(f, 1-f)·brick_size` against half the joint width, so mortar
width survives scale changes; warp brick edges with small fbm (±1-2 mm).

**Planks:** a one-dimensional brick grid, plank length random per row, grain offset per `id`.

**Tiles:** square grid, thin joints, each tile ±0.3 mm in height and slightly tilted; per-tile normals break reflections
into patches, which looks very real.

**Painted floor lines:** a `smoothstep` band along one axis, bent by `sin` and fbm, worn along walking lanes (fbm
stretched along the direction of travel).

## 5. Natural patterns

**Wood grain (flat-sawn face):** rings `fract(r · density)` with `r` = distance to the trunk axis (offset by fbm); a cut
parallel to the axis shows **cathedral Vs and long stripes**; earlywood (light) to latewood (dark) is sharp on one side,
soft on the other, `pow(fract(r·d), 3)`; ray fleck as short cross-grain streaks (oak); roughness and normal follow the
grain (anisotropy, `layered.md` §5).

**Layered rock:** bedding planes `y·k + noise`, one colour per layer from `hash(floor(st))`, dark at the gaps (§6).

**Plain weave (linen, cotton):** warp `abs(sin(u·π·n))`, weft `abs(sin(v·π·n))`, over/under by
`mod(floor(u·n) + floor(v·n), 2)`; thread thickness varies along its length (fbm on the thread axis), linen has random
thick **slubs**; height from whichever thread is on top.

**Meat or pineapple fibres:** fbm stretched hard along one axis (`(u·40, v·2)`), anisotropic normals.

**Bands between two boundaries (agate, onyx, growth rings in a shell or a cut geode):** bands that grow inward from a
rind toward a cavity follow **both** outlines, so neither distance alone works (distance to the rind ignores the
cavity, and the other way round). With signed distances `outer` (< 0 inside the rind) and `inner` (> 0 outside the
cavity), `t = inner / max(inner − outer, ε)` runs 0 at the cavity to 1 at the rind and morphs between the two shapes;
stripe it (`fract(t · n)` with uneven widths, filtered by §8). Points the bands wrap around (nubs on the wall) join the
outer boundary with a `min` of their distances. From glsl-studies (Gökay Aydoğan, MIT,
https://github.com/gokayfem/glsl-studies) `minerals/lib/01_agate_slice_with_bands_growing_inward_from_a_cavity.glsl`.

## 6. Sample recipes from abyssal-garden

(MIT, original author Noniv; paraphrased, verbatim code keeps the copyright notice.)

- **Shipwreck wood:** grain along `op.x`, planks from `fract(atan2(z, 2-y)*7)`.
- **Stone whale tail:** light base, dark streaks lengthwise, high `gloss`.
- **Coral and sponges:** palette from `hash(seed)` plus **fluorescence** `alb * flu * dot(light, (0.1, 0.5, 0.5))`, vivid
  in blue light.
- **Ray (fish):** dark back to light belly by `normal.y`; gills as `sin(z*110)` stripes in a band; white spots behind the
  eyes; iridescence `0.5 + 0.5*cos(2π*(vec3(0, .33, .67) + ndv*1.1 + noise))`.

## 7. Hue rotation without leaving the palette's brightness

Animating or varying a colour's hue by converting to HSV and back is costly in a shader and jumps at the wrap. Rotate the
RGB vector about the grey axis `a = normalize(1, 1, 1)` instead (Rodrigues' formula):
`c' = c·cosθ + (a × c)·sinθ + a·(a·c)·(1 − cosθ)`.
- Luminance stays close (exactly for the grey component), saturated colours swing through the hue wheel smoothly.
- Small θ (±0.2 rad) per object varies a palette without changing its value structure; larger angles for effects.

## 8. Contour and stripe lines of even width

Lines drawn at a fixed threshold of a field (`abs(fract(f) − 0.5) < 0.05`) are thick where the field changes slowly and
vanish where it changes fast. Divide by the field's screen derivative: `w = fwidth(f)`,
`line = 1 − smoothstep(0, w·px, abs(fract(f − 0.5) − 0.5))` for a line `px` pixels wide everywhere. The same applies to
topographic maps, wire grids on terrain and stripe patterns. A periodic pattern far away still needs the box filter
(`closeup.md` §7).

## 9. Recipes for specific patterns

Satin and twill weaves (floats, the 5-harness binding rule): `recipes/satin-weave.md`. Sawn plank grain from rings cut
by a plane: `recipes/sawn-plank-wood.md`. Crack networks in generations: `recipes/hierarchical-cracks.md`. Index:
`recipes/README.md`.

