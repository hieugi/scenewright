# Parallax layers for 2D games: absolute offsets, wrapping, pixel snap

Read this when: a 2D side-view or top-down game needs background layers (mountains, clouds, stars, cave walls) that
move slower than the world, wrap forever and may drift on their own.
Owner: scenewright-procedural. Related: `foreground-cutout.md` (3D foreground planes), `pixel-art-dither.md`, `game-camera.md` §10.

## When to use
Canvas 2D or WebGL 2D scenes with a camera. Layers are drawn in code into offscreen canvases (noise ridgelines,
star fields, cloud blobs), never loaded images.

## Principle and why
- **Absolute, not incremental:** compute each layer's offset from the camera position every frame,
  `off = mod(-(cam + v·t) / depth, W)`. A per-frame delta version accumulates error, jumps when the camera teleports
  (room change, respawn) and breaks if one frame moves more than a tile width.
- **Depth as a divisor:** factor `1/depth` on screen; depth 1 moves with the world, 2–8 for backgrounds, `Infinity`
  for a fixed sky. Auto-drift `v` is added before the divide so the drift is parallaxed too.
- **Tile count from the view:** draw `ceil(viewW / W) + 1` copies per axis, starting one tile left of the offset; a
  fixed 3×3 grid fails when a tile is smaller than the view.
- **Snap to the pixel grid** of the low-res buffer; a layer at a fractional offset shimmers against snapped sprites.
- **Bake each layer once** to an offscreen canvas of width `W` whose left and right edges match (draw shapes at x and
  x ± W), then blit.

## Minimal code
```js
function makeLayer(W, H, draw) {                         // draw(ctx, W, H) must be seamless across x = 0 / W
  const cv = new OffscreenCanvas(W, H), c = cv.getContext('2d'); draw(c, W, H); return cv;
}
const mod = (a, n) => ((a % n) + n) % n;
function drawLayer(ctx, L, camX, camY, t, viewW, viewH) {
  const ox = Math.round(mod(-(camX + L.vx * t) / L.depth, L.img.width));
  const oy = L.lockY ? L.y : Math.round(L.y - camY / L.depth);
  const n = Math.ceil(viewW / L.img.width) + 1;
  for (let i = -1; i < n; i++) ctx.drawImage(L.img, ox + i * L.img.width, oy);
}
// layers = [{ img: makeLayer(...), depth: 8, vx: 4, y: 20, lockY: true }, { ..., depth: 3 }, { ..., depth: 1.6 }]
// draw back to front, then the tile layer and sprites at depth 1
```

## Knobs
Three to five layers; depths roughly doubling (8, 4, 2); far layers lower contrast and closer to the sky colour;
drift 2–10 px/s for clouds; vertical parallax often off (`lockY`) in side-scrollers.

## Cost
Low: one `drawImage` per visible tile per layer. Bake layers once; rebake only on palette change.

## Pitfalls
- Depth 0 divides by zero: clamp depth to at least 1, use `lockX`/`lockY` flags for fixed layers.
- Seams at the wrap point: the baked layer must be periodic; draw any shape crossing an edge twice.
- Fractional offsets with smoothing off look jittery; round once, after the divide.
- Fast camera snaps (room changes) are fine with the absolute form; with deltas they need a reset.

## How to verify
Teleport the camera by 10 000 px: layers show the same picture as if it had scrolled there. Pan slowly for 5 s and
capture with `flicker.mjs`: no layer pixel jitters by ±1 between frames at constant speed. Look at the wrap seam.
