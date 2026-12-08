# Colour gradients and palette ramps in Oklab / OkLCh

Read this when: a sky, a time-of-day ramp, a fog colour, a heat map, a palette or a UI gradient blends between colours
and the middle looks muddy, grey, too dark or washed out.
Owner: scenewright-procedural. Template: `templates/oklab.js` (tested in `tests/oklab.test.mjs`). Related:
`scenewright-lighting` (exposure, tone mapping), `scenewright-director` `references/styles.md` (palettes).
Sources: Björn Ottosson, "A perceptual color space for image processing" (2020, public domain / MIT); default to
Oklab for gradients as in shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills).

## When to use
Any blend between two or more chosen colours that the eye follows: dawn-to-noon sky stops, a sunset band, fog that
tints with distance, a palette that ramps from shadow to light. Not for light itself: adding and scaling light stays
in linear RGB.

## Principle and why
- **Mixing the sRGB numbers** (what `mix()` on picked hex colours does) dips darker than both ends: red to blue
  measured Oklab lightness 0.44 against ends of 0.59 and 0.46.
- **Mixing linear RGB** runs bright: navy to orange measured 0.60 in the middle against an even 0.49, so a dusk sky
  looks washed out halfway.
- **Oklab** spaces lightness evenly (0.49 exactly). A straight line between near-complementary hues still crosses the
  grey axis (blue to yellow: chroma 0.05).
- **OkLCh** (lightness, chroma, hue) interpolates hue the short way round and keeps chroma (blue to yellow: 0.12, four
  times linear RGB). Results outside sRGB come back in by lowering chroma at constant lightness (`clampChroma`).
- Choose per ramp: OkLCh for saturated palettes and skies, Oklab for ramps meant to pass through neutral (sunlight
  to overcast).

## Minimal code
```js
import { srgbToLinear, gradient, bakeGradient } from './oklab.js';
const stops = [{ at: 0, color: srgbToLinear([0.05, 0.07, 0.25]) },   // night blue
               { at: 0.55, color: srgbToLinear([0.95, 0.45, 0.25]) }, // horizon orange
               { at: 1, color: srgbToLinear([1.0, 0.9, 0.7]) }];      // warm noon haze
const sky = gradient(stops, sunHeight01);                // linear RGB for a uniform, per frame
const row = bakeGradient(stops, 256);                    // sRGB RGBA8 row for a lookup texture
const lut = new THREE.DataTexture(row, 256, 1); lut.colorSpace = THREE.SRGBColorSpace; lut.needsUpdate = true;
```
```glsl
// OKLAB_GLSL from oklab.js defines linearToOklab, oklabToLinear, mixOklab (linear RGB in and out)
vec3 fogTint = mixOklab(uNearTint, uFarTint, smoothstep(20.0, 400.0, viewDepth));
```

## Knobs
Stop positions and colours; `space` `'oklch'` (keeps saturation) or `'oklab'` (passes through neutral); lookup width
(256 is enough for a sky; 64 for a fog ramp).

## Cost
Low. On the CPU per frame for a few uniforms, or once into a lookup texture. In GLSL, two `pow` per mix: prefer the
baked lookup when one ramp is sampled per pixel.

## Pitfalls
- **Stops given in sRGB but mixed as linear (or the reverse):** decode picked colours with `srgbToLinear` once, at
  the stops. Mark the baked row `SRGBColorSpace` so Three.js decodes it.
- **OkLCh with a grey stop:** grey has no hue; the template takes the other end's hue so the ramp does not swing
  through a random colour.
- **Hue taking the long way** (magenta to orange through green): the template wraps the hue difference to ±π.
- Mixing happens before lighting and tone mapping; a ramp tuned on a tone-mapped screen shifts when exposure changes.

## How to verify
Plot the ramp as a strip next to the linear RGB mix and the sRGB-number mix; read lightness at 9 points: it should
rise or fall evenly, with no dip. In the scene, capture the transition (dawn, dusk) at three times and compare the
middle frame with both ends side by side.
