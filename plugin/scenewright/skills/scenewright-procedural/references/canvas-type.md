# Canvas 2D, text and glyph effects

Read this when: you draw with Canvas 2D (UI effects, particles, signs, posters, 2D games), lay text along a curve, morph or dissolve text and logos, turn text into particles, or a 2D page is slow on a laptop.

Characters, skeletons and sprite atlases in 2D are `characters.md`. Text drawn as a texture for 3D uses the same rules
(§1, §2) and then becomes a material (`scenewright-materials`).

Contents
1. Canvas size, DPR and the frame budget
2. Batching: the main rule of Canvas 2D speed
3. Text along a path: arc length, subpaths, tangents
4. Glyph cost: angle quantization, font groups, colour strings
5. Text and logos as points; morphing point clouds
6. Dissolving text into dust that keeps its colours
7. Glyph atlases for 3D text
8. Particles on Canvas 2D: flow field, edge emitters, governor
9. Baked glow layers and dirty rectangles
10. When to leave Canvas 2D for a shader
11. Recipes
12. Diacritics and font coverage

---

## 1. Canvas size, DPR and the frame budget

- Backing store = CSS size × `min(devicePixelRatio, cap)` (cap 2, or 1.5 for full-screen effects), then
  `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` so drawing code stays in CSS pixels. Recompute on resize and DPR change
  (`matchMedia('(resolution: …dppx)')`), not only on window resize.
- Pixel-art and retro looks draw into a **small** canvas (CSS size ÷ pixel size) and let CSS scale it up with
  `image-rendering: pixelated`; drawing big squares into a full-resolution canvas costs far more.
- Canvas 2D runs on the CPU for many operations (`getImageData`, `filter: blur`, path tessellation). Budget ~4–6 ms per
  frame on a laptop for the whole canvas; measure with `performance.now()` around the draw, not by eye.
- `willReadFrequently: true` forces the canvas into CPU memory: use it only on the small offscreen canvas you read from,
  never on the one you display.
- Pause and still frame, reduced motion: `scenewright-director` `runtime.md` "Page lifecycle".

## 2. Batching: the main rule of Canvas 2D speed

Every state change (`fillStyle`, `font`, `globalAlpha`, `filter`, `lineDash`) and every `beginPath`/`fill` pair costs more
than the geometry itself.
- **Quantize the varying property** (alpha to 4–8 levels, size to a few buckets), collect all items of one bucket into a
  single `Path2D`, and `stroke()`/`fill()` once per bucket: thousands of particles become ~10–20 draw calls per frame.
- Sort by state, not by depth, unless overlap order is visible.
- `globalCompositeOperation = 'lighter'` for glows and sparks: additive, so order no longer matters and batching is free.
- Never build colour strings in the loop (`'rgba(' + r + …`): precompute a table of strings per quantized level at load.

## 3. Text along a path: arc length, subpaths, tangents

- Sample the path densely once (`SVGPathElement.getPointAtLength` at a small step, or flatten your own curves), store the
  points and a **cumulative arc-length table**. Position at distance `s` = binary search in the table, then interpolate;
  the tangent angle comes from the neighbouring samples. Walking by parameter `t` instead bunches glyphs on tight curves.
- **Split subpaths on jumps:** a gap between consecutive samples larger than a few steps means a new subpath (a letter's
  hole, a separate stroke); never let a glyph sit on the jump.
- Advance by each glyph's measured width (`measureText`), centre each glyph on its own arc position, rotate by the
  tangent. Letter spacing is extra arc length, not extra x.
- On closed paths, wrap `s` modulo the length so text can scroll endlessly.

## 4. Glyph cost: angle quantization, font groups, colour strings

- Browsers cache rasterized glyphs per font, size and transform. Text rotated to arbitrary angles misses the cache on
  every glyph. **Quantize rotations** (for example to 64 steps per turn): the steps are invisible on moving text and
  draw time drops several-fold.
- Group glyphs by font and size and set `ctx.font` once per group (font parsing is slow).
- Precompute the alpha or colour strings (§2) and reuse `measureText` results per character.
- Text that only rotates as a whole (a ring of text): draw it once into an offscreen canvas and rotate the bitmap. Rebuild
  only when the text or size changes, not on every resize event (debounce).

## 5. Text and logos as points; morphing point clouds

- **Text to points:** `fillText` into an offscreen canvas, read the alpha with `getImageData` once, keep the grid cells
  (step 6–14 px) whose alpha passes a threshold. Stagger the appearance by a hash of the index so points do not arrive
  in scan order.
- **Morphing between two shapes:** pairing points by index looks like shuffling. Sort both sets by polar angle around their
  centroids (and by radius within an angle bucket), pair in that order and pad the smaller set with duplicates: the
  morph reads as one shape turning into another.
- Ease each point with a spring or `1 − k^dt` smoothing, with a small per-point delay.

## 6. Dissolving text into dust that keeps its colours

Erase with `globalCompositeOperation = 'destination-out'` and a radial gradient around the pointer (or a growing mask), and
spawn dust from **the pixels that were just erased**: read that small rectangle with `getImageData` before erasing, pick
opaque pixels, and give each particle that pixel's colour. The dust then matches gradients and multicolour text exactly.
- Read only the small rectangle, at a limited rate (every 40–120 ms), never the whole canvas per frame.
- Pull particles with a frame-rate independent ease: `v = lerp(v, target, 1 − k^steps)` with fixed steps.

## 7. Glyph atlases for 3D text

Many small text planes (keys, labels, falling characters) can share one texture: draw all glyphs into an atlas grid once,
then give each `PlaneGeometry` the UVs of its cell (patch the uv attribute at build). One material, one texture, and with
`InstancedMesh` plus a per-instance cell index, one draw call. Pad cells by 2–4 px so mipmaps do not bleed neighbours.

## 8. Particles on Canvas 2D: flow field, edge emitters, governor

- **Flow field precomputed once:** white noise on a small tileable grid (256²), blurred by a few separable box passes
  (approximates a Gaussian), then the curl `(∂P/∂y, −∂P/∂x)` with a wide stencil. Sample bilinearly, two octaves drifting
  over time. Curl fields are divergence-free, so particles swirl instead of clumping in sinks.
- **Emit from a shape's edge:** blur the shape's alpha a little, take pixels with a large alpha gradient, store their
  outward normal (−gradient), and choose emitters by weight through a cumulative table and binary search. Some
  particles stay pinned along the tangent (they draw the outline), others leave along the normal (the fringe).
- **Warm-up:** step the system a second or two before the first visible frame so it does not start empty.
- **Governor:** average frame time over ~1 s; above ~22 ms reduce the active particle count, below ~14 ms raise it slowly;
  keep a floor so the effect never disappears.

## 9. Baked glow layers and dirty rectangles

A glowing sign or neon outline is several strokes of the same path: widening lines with growing `filter: blur()`, added
with `'lighter'`, plus a thin bright core. Blur is very slow per frame, so **bake** each layer once into offscreen
canvases (the wide spill at a third of the resolution, the bloom at half), composite them per frame with `drawImage`,
and redraw only the **dirty rectangle** around the part that flickers. Specular glints: a stroke offset upward, clipped
to the tube with `'destination-in'`. Recipe: `recipes/neon-sign-2d.md`.

## 10. When to leave Canvas 2D for a shader

Move to a fragment shader (WebGL2 or a full-screen quad in Three.js) when the effect is:
- a grid of cells, dots or pixels updated every frame (tens of thousands of `fillRect` or `arc` calls are CPU-bound on a
  laptop; the same pattern is one draw call in a shader);
- a per-pixel field (noise, gradients, distortion);
- blur or glow that must change every frame.
Keep Canvas 2D for text layout, vector paths, a few thousand batched particles, and anything baked once.

## 11. Recipes

`recipes/text-on-path.md` (text flowing along curves and logos), `recipes/spark-fringe-2d.md` (sparks and fur along a
silhouette), `recipes/neon-sign-2d.md` (baked neon tubes with flicker), `recipes/pixel-art-dither.md` (retro pixel buffer).
Index: `recipes/README.md`.

## 12. Diacritics and font coverage

- **Lay text out by grapheme cluster, never by code point.** Normalize to NFC, then split with
  `Intl.Segmenter(lang, { granularity: 'grapheme' })`; per-glyph placement (text on a path, dust, points) otherwise
  turns a combining mark into a glyph of its own, set beside its letter. *Why:* demo 11's curved Vietnamese title.
- **Pick fonts that cover the language on every target OS, first in the stack.** A font without a precomposed letter
  makes the browser build it from a fallback font, and the marks land in the wrong place or beside the letter.
  Vietnamese letters with two marks are covered by Times New Roman, Cambria, Palatino Linotype, Segoe UI and Noto;
  Georgia is not (the title rendered split apart on the user's machine while the dev machine's DejaVu looked fine).
  Check on the user's OS, not only on the build machine.
- The same rule holds for canvas textures inside 3D scenes (signs, banners, plaques).
