# Liquid metal bands: parallel spectral contours for a UI or hero surface

Read this when: a button, badge, logo plate or hero strip should look like poured chrome with fine rainbow bands that
flow, dent under the pointer and ripple on click. A **stylized 2D effect for small screen areas**, not physical metal.
Owner: scenewright-materials. Related: `layered.md` §7 (real thin-film iridescence), `physical-values.md` (real metal F0),
`closeup.md` §7 (band aliasing); presentation and post: `scenewright-procedural` `references/lighting-post.md`.

## When to use
Flat UI or a fake-3D panel in a full-screen quad, where the user wants "molten chrome" rather than a lit object. For a
metal object in a lit 3D scene use metalness 1, measured F0 and an environment (`physical-values.md`, `scenewright-lighting`).

## Principle and why
- **Build the field so its contour lines are parallel by construction:** `V = (y − valley(x)) · density(x)`. Every
  contour is the same curve `valley(x)` shifted, so bands never cross or break up the way noise contours do; `density`
  varying along `x` crowds the bands at one end and opens them at the other, which reads as a curved, reflective sheet.
- **Self-refraction:** move the sample point along the field gradient and evaluate again, `p' = p + a·∇V/(1+|∇V|)`.
  Bands fold over each other at steep spots like reflections in a dented surface.
- **Spectral sum:** evaluate the band profile `M` times with a phase shift growing toward the blue end (dispersion,
  shorter wavelengths shift more), tint each by a wavelength colour and divide by the summed weights. Edges of each band
  split into rainbow fringes; the centre stays white. Without the normalisation the result drifts in hue.
- **Band profile** with a bright plateau and a fast drop (`tone(fract(V·k))`), not a sine: chrome is mostly bright with
  thin dark reflections.
- **Pointer and click** move the field (`V −= dent · gauss(p − pointer)`; ripple `V += a·cusp(|p − c| − speed·t)`), never
  add light on top. A cusp-shaped crest (`exp(−|x|^0.7)`) reads like metal more than a Gaussian.

## Minimal code
```glsl
float field(vec2 p){ float valley = 0.22*sin(1.9*p.x + 0.3*t) + 0.08*sin(4.3*p.x - 0.2*t);
                     return (p.y - valley) * exp(0.45*sin(1.2*p.x + 0.4)); }
float tone(float x){ x = fract(x); return smoothstep(0.0,0.05,x) * (1.0 - smoothstep(0.62,0.8,x)); } // wide plateau
vec3 wl(float w){ return clamp(1.0 - 3.0*abs(vec3(w) - vec3(0.12, 0.5, 0.88)), 0.0, 1.0); } // red..blue tents
vec3 liquidMetal(vec2 p){
  const float e = 0.002; float v = field(p);
  vec2 g = vec2(field(p + vec2(e,0)) - v, field(p + vec2(0,e)) - v) / e;  // finite differences, not dFdx
  v = field(p + 0.08 * g / (1.0 + length(g)));
  vec3 c = vec3(0); vec3 wsum = vec3(0);
  for (int i = 0; i < 12; i++){ float w = float(i) / 11.0; vec3 k = wl(w);
    c += k * tone(v * 2.6 + 0.15 * w * w); wsum += k; }
  float sky = mix(0.55, 1.0, smoothstep(-1.0, 1.0, p.y));        // brighter above: a reflected sky
  return mix(vec3(0.03, 0.035, 0.05), vec3(0.97, 0.96, 0.94) * sky, c / wsum);
}
```

## Knobs
Band frequency 2–4 per screen height reads as chrome; 8 and up turns into op-art stripes. Density swing (the exponent
amplitude) 0.3–0.6: near 1 one end crowds into stripes. Dark part narrow (a fifth to a third of each band); dispersion
0.1–0.3 (wider fringes read as coloured stripes); refraction 0.03–0.15; samples 8–24 (fewer = coarser fringes); add a slow fbm
to `valley` for drift. Tint the dark part slightly cool and the plateau warm for chrome.

## Cost
High per pixel (`M` × field evaluations). Fine for a button or a strip; for a full-screen background halve resolution
and lower `M`, or measure first. Draw only inside the element (scissor or quad size), not the whole canvas.

## Pitfalls
- Gradient from `dFdx/dFdy` is constant per 2 × 2 pixel quad and shows blocks in the folds: use finite differences.
- Bands thinner than a pixel alias; lower the band contrast by `fwidth(v · k)` (`closeup.md` §7).
- Calling it metal in a lit scene: it ignores lights and environment; never mix it with PBR metal in one frame.

## How to verify
Still at 1× and 2× DPR: bands parallel, fringes only at band edges, no blocks; pointer drag dents smoothly; a hidden
tab or reduced motion stops the flow (`scenewright-director` `references/runtime.md`).
