# Pixel diorama render: 3D at pixel resolution, texel-snapped camera, sharp-bilinear upscale

Read this when: a lit 3D scene (isometric board, miniature, tower defense, tactics map) should read as pixel art
while the camera pans and zooms smoothly, and the palette may stay rich (not a strict 8–16 colour look).
Owner: scenewright-procedural. Related: `pixel-art-dither.md` (strict palette line), `scenewright-director` `styles.md` §2,
`game-camera.md` §12, `scenewright-materials` `recipes/texel-art-textures.md`. Source: an isometric tower-defense case study.

## When to use
Orthographic 3D seen from above at a fixed angle, rendered into a small target and shown big. Not for free-flying
perspective cameras (texel snapping only holds for an orthographic camera that does not rotate).

## Principle and why
- **Pixel budget, not a fixed divisor:** one scene texel covers at least 2 device pixels, the target stays under about
  690 k pixels and 620 rows. The same look then holds on a DPR 3 phone and a 4K screen.
- **Snap the camera to whole texels:** round the camera target, in the view plane, to the texel size. Static geometry
  then lands on the same texels every frame and nothing crawls while the camera moves.
- **Give the remainder back at the upscale:** the part under one texel becomes a sub-texel offset in the upscale pass,
  so panning stays smooth. Shift the dither origin by the whole texels moved: the dither then sticks to the world.
- **Sharp-bilinear upscale:** each texel stays a flat block and only a one-device-pixel band at its edge is blended.
  Any zoom factor keeps even block widths without shimmering; CSS `pixelated` needs whole-number factors.
- **Mild quantise:** Bayer 8×8 plus about 28 levels per channel after tone mapping keeps a pixel texture in gradients
  without a palette. Film grain goes in **after** the upscale, at screen resolution, so it reads as film, not texels.

## Minimal code
```js
// Target size from a pixel budget (dw, dh = drawing-buffer size in device pixels).
const texel = Math.max(2, Math.sqrt(dw * dh / 690000), Math.min(dw, dh) / 620);
let ih = Math.max(Math.round(dh / texel * quality), Math.min(dh, 240)), iw = Math.round(dw * ih / dh);
// Each frame: right/up axes of the camera, px = world units per texel = viewHeight / ih.
const u = target.dot(right), v = target.dot(up), us = Math.round(u / px) * px, vs = Math.round(v / px) * px;
sub.set((u - us) / px, (v - vs) / px);                          // uniform of the upscale pass
ditherOfs.set(((Math.round(us / px) % 8) + 8) % 8, ((Math.round(vs / px) % 8) + 8) % 8);
target.addScaledVector(right, us - u).addScaledVector(up, vs - v); // camera looks at the snapped target
```
```glsl
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(0.5 * a) * 0.25 + bayer2(a); }
// Composite pass (target size), after tone mapping and gamma: c = floor(c * 28.0 + bayer8(gl_FragCoord.xy + uDither)) / 28.0;
// Upscale pass (screen size). uTex = target size, uOut = screen size, uSub = remainder in texels.
vec2 texel = vUv * uTex + uSub, scale = max(uOut / uTex, vec2(1.0));
vec2 tf = floor(texel), f = texel - tf, region = 0.5 - 0.5 / scale, cen = f - 0.5;
vec2 off = (cen - clamp(cen, -region, region)) * scale + 0.5;
vec3 c = texture2D(tColor, (tf + off) / uTex).rgb;                // tColor uses LINEAR filtering
c += (hash12(gl_FragCoord.xy + uSeed) - 0.5) * uGrain * (0.35 + 0.65 * (1.0 - dot(c, vec3(0.333))));
```

## Knobs
Texel 2–4 device px (3 at 1080p with zoom ~1.25 keeps a 1.7 u hero about 40 texels tall); levels 20–40 by day,
~56 for night scenes; grain 0.02–0.05, stronger in the darks; camera pitch about 38°, yaw 45°; scene and post targets
NEAREST, the final target LINEAR for the sharp-bilinear pass.

## Cost
Low: the scene and every post pass run at about a quarter of the screen pixels or fewer. The upscale pass is one tap.

## Pitfalls
- A camera zoomed by a non-integer factor **without** snapping makes sprites and edges shimmer: snap, then upscale.
- Snapping a rotating or perspective camera does not work; keep yaw fixed while pixels are visible.
- Dither indexed without the snapped offset swims across the screen as the camera pans.
- Per-pixel glitter on water at this resolution flickers: use broad, slow ripples instead.
- Grain before the quantise belongs to the strict-palette line; here it goes after the upscale.
- Recreating targets on every resize event: rebuild only when the computed size changes.
- Few levels plus an ordered 8×8 dither flicker between the lowest two steps over near-black water and ground and read
  as a screen-door grid at night: raise the levels and use sparse noise, not ordered dither, in dark effects.
- Haze, valley mist and extra fill lights added "for atmosphere" wash the look out: a blind A/B lost 4 of 7 views to it.
- Seen from above there is no sky: draw moon and sun only as reflections or light, never as a disc in the world.

## How to verify
Shoot two frames half a texel of camera pan apart: static edges must stay on the same blocks (crop with
`ab-sheet.mjs --crop ... --nearest`). Zoom by 1.37×: block widths stay even. Count unique colours in a gradient region:
about 28 steps per channel, with an ordered pattern that does not move when the camera does.
