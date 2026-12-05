# Vibration modes: Chladni figures, bell and drum patterns

Read this when: a background or audio-reactive visual should show standing-wave patterns, nodal lines of a vibrating
plate, drum or bell, rings that pulse on a strike, or sand-on-a-plate figures.
Owner: scenewright-procedural. Related: `scenewright-audio` `references/synthesis.md` (strike sounds, analyser input), `scenewright-materials`
`references/noise-patterns.md` (line patterns with fwidth).

## When to use
A full-screen or panel shader where the pattern itself is the subject. Cheap, mathematical, reads as "physics" or
"sound made visible".

## Principle and why
- **Circular membrane (drum, bell):** a mode is `f = J_m(k·r)·cos(m·θ)`. Bessel functions are costly; for a visual,
  `cos(x − φ)/√(1 + x)` has the same look (oscillation with amplitude decaying like `1/√x`).
- **Square plate (classic Chladni):** `f = cos(nπx)·cos(mπy) − cos(mπx)·cos(nπy)` over `x, y ∈ [0,1]`: two integers give
  a whole family of figures.
- **Nodal lines are where `f = 0`.** Draw `1 − smoothstep(0, w, |f|/fwidth(f))` so lines keep one pixel width
  everywhere; a fixed threshold on `|f|` gives lines that thicken where the field is flat and vanish where it is steep.
- **Strike ring:** a Gaussian around `r = c·(t − t₀)` that brightens the pattern as it passes, plus a shift of the phase.
- **Changing mode** without a seam: cross-fade between two integer modes, never animate `m` continuously.

## Minimal code
```glsl
uniform float uTime, uStrike, uMode, uNext, uBlend; in vec2 vUv; out vec4 o;   // vUv in [-1,1]
float J(float x){ return cos(x - 0.785) / sqrt(1.0 + abs(x)); }
float modeField(vec2 p, float m, float k){ float r = length(p), th = atan(p.y, p.x); return J(k * r - uTime) * cos(m * th); }
void main(){
  float m0 = floor(uMode), m1 = floor(uNext);                       // integers only
  float f = mix(modeField(vUv, m0, 14.0), modeField(vUv, m1, 17.0), uBlend);
  float line = 1.0 - smoothstep(0.0, 1.5, abs(f) / fwidth(f));      // even 1-2 px nodal lines
  float r = length(vUv), ring = exp(-pow((r - (uTime - uStrike) * 0.8) / 0.05, 2.0));
  vec3 c = vec3(0.9, 0.8, 0.6) * line * (0.4 + 1.6 * ring) + vec3(0.05) * (1.0 - r);
  o = vec4(c, 1.0);
}
```

## Knobs
`m` 2–8, wave number 8–25, line width 1–2 px, ring speed and width per scene; for the square plate `n, m` 1–7 with
`n ≠ m`. Drive the strike from a click, a beat or an audio analyser peak.

## Cost
Low: one `atan`, a few `cos` per pixel (twice while cross-fading).

## Pitfalls
- **A non-integer `m` makes `cos(mθ)` jump at θ = ±π:** a visible seam along the negative x axis. Keep `m` an
  integer and blend between modes.
- `uv` built from CSS size while `gl_FragCoord` is in buffer pixels stretches or offsets the centre on DPR 2 screens:
  build uv from the drawing-buffer size.
- `fwidth` is not available in WebGL1 without the derivatives extension; fall back to a width from the pixel size.
- Lines from `|f| < threshold` without `fwidth` alias at the centre where the field changes fastest.

## How to verify
Screenshot at two DPR values: lines one width everywhere, centred pattern, no seam on the left horizontal axis.
Frames during a cross-fade: no pop.
