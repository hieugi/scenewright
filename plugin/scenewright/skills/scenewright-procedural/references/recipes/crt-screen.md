# CRT screen (curved tube, phosphor mask, scanlines, tape glitch)

Read this when: a page, game screen or 3D prop needs the look of a cathode-ray television or arcade monitor.
Owner: scenewright-procedural. Related: `references/lighting-post.md` (post chain), `references/canvas-type.md` (text drawn on a
canvas), `scenewright-director` `references/styles.md`.

## When to use
A full-screen post pass over a texture (a canvas with text, or the scene's render target), or the same shader on the
glass of a TV model. Retro consoles: draw the content at a very low resolution (for example 320×180) with NEAREST
filtering, then apply this pass at screen resolution.

## Principle and why
- **Barrel curve:** push uv outward by `k·r²` around the centre; outside `[0,1]` is black bezel. One parameter reads as
  "glass tube" without any 3D.
- **Phosphor triads:** three cosines across buffer x, phase-shifted by a third of a period per channel. The triad
  width is given in CSS pixels and converted with DPR, otherwise it beats against the pixel grid (moire) on DPR 2.
- **Scanlines:** darken between lines with `mix(1 − depth, 1, s²)`; tie the line count to the content's own rows, not
  to the buffer height, so resizing does not change the look.
- **Colour fringe** grows with `r²` (lens-like): sample R and B slightly in and out along the radius.
- **Tape glitch:** split the screen into rows, hash `(row, floor(t·rate))`; rows above a threshold slide sideways.
  A slow noise band rolling down the screen and a noisy bottom strip finish the effect.

## Minimal code
```glsl
uniform sampler2D uTex; uniform vec2 uBuf; uniform float uDpr, uTime, uRows, uK; in vec2 vUv; out vec4 o;
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  vec2 c = vUv * 2.0 - 1.0; float r2 = dot(c, c);
  vec2 uv = (c * (1.0 + uK * r2)) * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) { o = vec4(0, 0, 0, 1); return; }
  float row = floor(uv.y * 90.0), g = step(0.93, h21(vec2(row, floor(uTime * 12.0))));
  uv.x += g * (h21(vec2(row, 7.0)) - 0.5) * 0.04;                  // a few rows jump sideways
  vec2 dir = normalize(c + 1e-5) * 0.0025 * r2;
  vec3 col = vec3(texture(uTex, uv - dir).r, texture(uTex, uv).g, texture(uTex, uv + dir).b);
  float s = sin(3.14159 * uv.y * uRows);
  col *= mix(0.55, 1.0, s * s);                                    // scanlines from content rows
  float triad = 3.0 * uDpr;                                        // 3 CSS px per triad
  vec3 ph = vec3(0.0, 2.094, 4.189);
  col *= 0.75 + 0.25 * cos(6.2832 * gl_FragCoord.x / triad - ph);  // phosphor mask in buffer pixels
  col *= 1.0 - 0.35 * r2;                                          // tube falloff
  o = vec4(col * 1.25, 1.0);
}
```

## Knobs
`uK` 0.05–0.15, glitch threshold 0.9–0.97 and rate 8–20 Hz, fringe 0.001–0.004, scanline depth 0.3–0.5, triad 2–4 CSS
px, gain 1.1–1.4 to win back the mask's loss. All tuned per scene in check rounds.

## Cost
Low in the shader (about 4 texture reads per pixel). The real cost is uploading the content: re-upload a canvas only
when it changed, and cap the post buffer (for example width 640–1920 px and at most about 2.5 MP).

## Pitfalls
- `uBuf` and anything compared with `gl_FragCoord` must be in drawing-buffer pixels, not CSS pixels.
- A `fract(sin(x)·43758)` hash bands on mediump GPUs; use an arithmetic hash like `h21` above.
- Glitch timing on frame count (`t += 1/60`) runs twice as fast at 120 Hz; drive it from real time.
- The mask and scanlines halve brightness; compensate with gain, not by removing them.
- A dark picture (a night scene on the set) is crushed to near-black by mask, scanlines and vignette: lift the black
  level (`0.14 + 0.86 * pow(c, 0.75)`) and soften the vignette (demo 11, the TV read as a dark box).

## How to verify
Screenshot at DPR 1 and 2 (`shot.sh --scale`): triads visible but no moire bands, corners black and rounded, text
still readable at the centre. Two frames 100 ms apart differ only in a few glitch rows.
