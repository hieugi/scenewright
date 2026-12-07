# Light beams and lasers with haze, spokes and prism fringes

Read this when: a scene or UI needs laser beams, light rays fanning from a point, a sunburst, a scanner line or a
glowing line that should look like it shines through haze.
Owner: scenewright-procedural. Related: `references/lighting-post.md` (fog, god rays, post chain), `scenewright-lighting` for real lights.

## When to use
Screen-space or plane-space beams drawn by a fragment shader from a distance field (distance to a line, segment or
ray), composited additively. Not for beams that must light the scene: those need a light plus this as the visible
"air" part.

## Principle and why
- **Two profiles:** a sharp Gaussian core `exp(−(d/w)²)` plus a wide halo with a heavier tail `exp(−(d/W)^s)`, `s` a
  little above 1. A pure Gaussian halo dies too fast and looks like a neon tube; the slower tail reads as light
  scattered in haze or smoke.
- **Spokes of constant width:** for N rays from a centre, measure the angular distance to the nearest ray and multiply
  by radius, so the result is a distance in pixels. `abs(sin(Nθ))` instead makes rays widen with distance and blur into
  a wash near the edge.
- **Prism fringe:** evaluate the same distance at `d − δ` for red and `d + δ` for blue; the beam edge separates into
  colour without any extra geometry.
- Compose in HDR, then tone map with a soft curve `c / (c + k)` so overlapping beams saturate instead of clipping.
- **Spill on real surfaces:** a beam that passes near a floor or wall must light it. Place 3–6 point sources along the
  beam with its colour and the power of the visible part, falloff `P / (d² + ε)` (ε keeps a contact hot spot finite),
  added in the receiver's shader (idea from glsl-studies, Gökay Aydoğan, MIT, `vfx_palette/lib/01_arcane_slash_arc.glsl`).

## Minimal code
```glsl
uniform vec2 uCenter; uniform float uTime, uN, uW, uWide; in vec2 vPx; out vec4 o; // vPx in buffer pixels
float beam(float d, float w, float W){ return exp(-(d*d)/(w*w)) + 0.35 * exp(-pow(d / W, 1.2)); }
void main(){
  vec2 p = vPx - uCenter; float r = length(p), a = atan(p.y, p.x) + uTime * 0.1;
  float sector = 6.2832 / uN;
  float da = abs(mod(a + 0.5 * sector, sector) - 0.5 * sector);   // angle to nearest spoke
  float d = da * r;                                               // arc length: pixels, constant width
  float fall = 1.0 / (1.0 + r * 0.004);
  vec3 c = vec3(beam(abs(d - 0.8), uW, uWide), beam(d, uW, uWide), beam(d + 0.8, uW, uWide)) * fall;
  c *= vec3(1.0, 0.45, 0.8);                                      // beam tint
  o = vec4(c / (c + 0.6), 1.0);                                   // soft tone map, then add over the scene
}
```

## Knobs
Core width `w` 1–3 px, halo `W` 15–60 px, tail exponent 1.1–1.5, fringe offset 0.5–1.5 px, spokes 6–24, tone constant
0.4–1.0. For a single laser use the distance to a segment instead of the spoke distance.

## Cost
Low to medium: one `exp`, one `pow` per channel per pixel. Restrict the quad to the beam's bounding area when the beam is
thin, and run at DPR ≤ 1.5.

## Pitfalls
- `pow(d/W, s)` with negative `d` is undefined in GLSL; the fringe offsets can push `d` below zero: use `abs(d ± δ)`.
- Additive beams over a bright background wash to white; lower the halo or tint the background darker under the beams.
- A fog or halftone mask on top should fade with distance in the same space (pixels), or it looks pasted on.
- Drive rotation from real time; per-frame increments speed up on 120 Hz screens.
- **A window or door shaft toward the viewer** lies over its own facade and reads as a sourceless band across the wall
  (demo 11). Shafts need a side view and haze lit between a visible source and a darker background; otherwise show
  the lit opening and the pool of light on the ground instead.

## How to verify
Screenshot: rays keep the same width from centre to edge, the halo extends well beyond the core, edges show a faint
red/blue split. A crop at 400 % (`ab-sheet.mjs --crop`) shows no banding in the halo.
