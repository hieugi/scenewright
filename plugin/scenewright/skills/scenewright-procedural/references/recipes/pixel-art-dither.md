# Pixel art look: low-res buffer, ordered (Bayer) dither, fixed palette

Read this when: a background, game or effect should look like retro pixel art with a limited palette and dithered
gradients, rather than smooth shading.
Owner: scenewright-procedural. Related: `scenewright-director` `references/styles.md` §2, `recipes/crt-screen.md` (for a monitor on top),
`recipes/pixel-diorama-render.md` (the other pixel line), `recipes/pixel-font-hud.md`.

## When to use
Any field you can compute per pixel (noise, a gradient, a lit 3D scene in a render target) that should end up in
8–16 flat colours. Works for 2D backgrounds and as the last pass of a 3D scene. Two pixel lines exist: this one is the
**strict palette** (every pixel is a palette colour, grain before the quantise). A lit 3D scene that should look
pixelated but keep rich colour, with a smoothly panning camera, is the **pixel diorama** line in
`pixel-diorama-render.md` (mild quantise, grain after the upscale, texel-snapped camera, sharp-bilinear zoom).

## Principle and why
- **Render small, show big:** the drawing buffer is the CSS size divided by `pixelSize` (DPR ignored on purpose); CSS
  scales it up with `image-rendering: pixelated`. Each art pixel is then exactly one buffer pixel: the cheapest and the
  crispest option.
- **Ordered dither:** before quantising, add a per-pixel threshold from a Bayer matrix. Smooth gradients become
  regular cross-hatch patterns instead of bands; the pattern is stable over time, unlike random dither.
- **Grain before quantising**, never after: noise added after the palette lookup produces off-palette colours.
- **Palette lookup** by index: the field picks one of N steps, the palette maps the step to a colour, so the art
  director can swap palettes without touching the field.

## Minimal code
```glsl
// WebGL2. Bayer 4x4 threshold from bit interleaving of (x xor y, y); exact values 0..15.
float bayer4(ivec2 p){
  p &= 3; int a = p.x ^ p.y, b = p.y;
  int v = ((a & 1) << 3) | ((b & 1) << 2) | (((a >> 1) & 1) << 1) | ((b >> 1) & 1);
  return (float(v) + 0.5) / 16.0;
}
uniform vec3 uPal[8]; uniform float uTime; out vec4 o;
float field(vec2 p){ return 0.5 + 0.5 * sin(p.x * 0.05 + uTime * 0.3) * cos(p.y * 0.04); } // any 0..1 field
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy);                       // buffer pixel = art pixel
  float f = field(gl_FragCoord.xy);
  float levels = 8.0;
  float idx = floor(f * (levels - 1.0) + bayer4(px));      // threshold in [0,1) decides round-up
  o = vec4(uPal[int(clamp(idx, 0.0, levels - 1.0))], 1.0);
}
```
```js
const px = 4;                                              // art pixel size in CSS px
canvas.width = Math.floor(innerWidth / px); canvas.height = Math.floor(innerHeight / px);
canvas.style.cssText = `width:${canvas.width * px}px;height:${canvas.height * px}px;image-rendering:pixelated`;
```

## Knobs
`pixelSize` 3–6 CSS px, palette 6–16 colours (ramp from dark to light in perceived brightness), Bayer 4×4 for most
work (8×8 for very soft gradients, 2×2 for a harsh look), grain 0–0.1 of a step.

## Cost
Very low: the buffer has `1/pixelSize²` of the pixels. A 3D scene rendered into a target of that size is cheap too.

## Pitfalls
- Dither indexed by `uv` instead of `gl_FragCoord` stretches with the canvas and stops lining up with art pixels.
- Animating the threshold makes the whole screen crawl; animate the field, keep the matrix fixed. Camera motion in a
  3D scene also crawls: snap the camera to whole art pixels when the style allows.
- CSS size not an exact multiple of `pixelSize` gives uneven pixel widths; floor the buffer and size CSS from it.
- A camera that zooms by a non-integer factor without rounding its position makes sprites shimmer (a common fault in
  older 2D engines): zoom in whole steps, or render small and use the sharp-bilinear upscale of `pixel-diorama-render.md`.
- Quantise in display (sRGB) space; linear-space steps look bunched in the darks.

## How to verify
Screenshot and zoom one region with `ab-sheet.mjs --crop ... --nearest`: every block is `pixelSize` CSS px, only palette
colours appear (count unique colours), gradients show a regular dither pattern rather than bands.
