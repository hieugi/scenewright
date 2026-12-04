# Neon sign in Canvas 2D (baked glow layers, flicker by dirty rectangle)

Read this when: a page, shop front or night scene needs a glowing neon sign or neon lettering, cheaply, with tubes,
glow spill and occasional flicker.
Owner: scenewright-procedural. Related: `references/canvas-type.md` (paths, batching, dirty rectangles),
`scenewright-lighting` (emissive surfaces and bloom in 3D scenes).

## When to use
2D UI or a sign texture on a 3D plane. For a 3D neon tube that lights its surroundings use an emissive mesh plus a
light in `scenewright-lighting`; this recipe can still supply the sign's texture.

## Principle and why
- **Glyphs as stroked paths**, not filled text: neon is a bent tube of constant width. Define letters with
  move/line/quadratic/arc commands (or take a font's outline once and simplify it).
- **Glow = the same stroke repeated** with growing line width and growing blur, composited with `lighter`. Real neon
  glow is scattered light around the tube; widening blurred strokes reproduce it with no shader.
- **Bake once:** the wide spill at about 1/3 resolution, the bloom at 1/2, the tube and its specular at full. Blurs
  are the expensive part; doing them per frame is what makes 2D neon slow.
- **Specular:** a thin pale stroke offset towards the light, clipped to the tube with `destination-in`.
- **Flicker:** per frame, only the flickering letter's bounding rectangle is cleared and redrawn from the baked layers.

## Minimal code
```js
function layer(w, h, scale, draw) {                 // bake one layer at a fraction of full resolution
  const c = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale)), g = c.getContext('2d');
  g.scale(scale, scale); draw(g); return c;
}
function strokeAll(g, paths, width, color, blur) {
  g.save(); g.filter = blur ? `blur(${blur}px)` : 'none';
  g.lineCap = g.lineJoin = 'round'; g.lineWidth = width; g.strokeStyle = color;
  for (const p of paths) g.stroke(p); g.restore();
}
function bakeNeon(w, h, paths, hue) {
  const spill = layer(w, h, 1 / 3, g => strokeAll(g, paths, 40, `hsla(${hue},100%,55%,.25)`, 30));
  const bloom = layer(w, h, 1 / 2, g => { strokeAll(g, paths, 14, `hsla(${hue},100%,60%,.6)`, 10); });
  const tube = layer(w, h, 1, g => {
    strokeAll(g, paths, 6, `hsl(${hue},100%,75%)`, 0);
    g.globalCompositeOperation = 'source-atop';      // specular only where the tube is
    g.translate(-1, -1.5); strokeAll(g, paths, 1.5, 'rgba(255,255,255,.9)', 0);
  });
  return (ctx, x = 0, y = 0, sw = w, sh = h) => {    // draw the whole sign or a dirty rectangle
    ctx.globalCompositeOperation = 'lighter';
    for (const L of [spill, bloom, tube]) {
      const s = L.width / w; ctx.drawImage(L, x * s, y * s, sw * s, sh * s, x, y, sw, sh);
    }
    ctx.globalCompositeOperation = 'source-over';
  };
}
```

## Knobs
Tube width 4–8 px, bloom 2–3× tube width, spill 5–8×, blur radii 1.5× the stroke width, alpha per layer 0.2–0.7.
Flicker: a letter drops to 10–30 % for 40–120 ms at random 2–10 s intervals; a "dying" tube buzzes in bursts.

## Cost
Near zero per frame once baked (three `drawImage` calls, or only the dirty rectangle). Baking takes tens of ms; do it
at load and on resize, not per frame.

## Pitfalls
- `ctx.filter` blur every frame is CPU-heavy and stalls on integrated GPUs; bake it.
- Some browsers lack `ctx.filter`: fall back to `shadowBlur` with `shadowColor` on the stroke.
- `lighter` over a light background washes out; neon needs a dark wall behind it.
- Scale the canvas by DPR (or the tube looks soft) but bake the spill at reduced resolution regardless.
- Clearing a dirty rectangle must also clear the glow margin, or old glow stacks up and brightens over time.

## How to verify
Screenshot over a dark background: thin bright core, visible halo, soft wide spill, white specular along the top of
the tube. Leave it running a minute and compare frames: brightness must not creep up.
