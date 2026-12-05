# Pencil and pen icons in Canvas 2D: item art drawn by a hand, seeded per item

Read this when: a game or page needs item icons, class plates, cards or badges that look drawn in pen and coloured
pencil, all generated in code, with every instance a little different.
Owner: scenewright-procedural. Related: `pencil-hatching.md` (the same hand in 3D), `canvas-type.md`, `scenewright-director`
`styles.md` §2. Source: a pencil action-RPG case study.

## When to use
Icons described as SVG path strings (or point lists) drawn once into a cached canvas. Not for animated UI (redraw cost)
or for pixel-art icons (`pixel-font-hud.md`, `autotile-2d.md`).

## Principle and why
- **Pen runs, not strokes:** flatten each path into points, push each point along its normal by slow 1D noise (wobble
  ~0.55 units on a 100-unit icon), then stroke in chunks of ~6 points, each with its own width (0.74–1.14 ×) and alpha
  from a second noise. *Why:* one `ctx.stroke()` per path has constant width and reads as vector clip art.
- **Overshoot at closes:** a closed run goes 2–5 points past its start, jittered. *Why:* a hand never meets its start
  exactly; the overshoot is what reads as "drawn".
- **Hatching through a `keep(x, y)` function:** parallel lines at the page's one slant, clipped to the shape, cut into
  short dashes; a dash is laid when `keep(mid) > random()`. Base fill: `keep = 0.93`; shade: a deeper pencil at
  slant + ~9°, `keep` rising away from the light direction. *Why:* one function decides density, so shade, halos and
  glows share one code path.
- **Three Path2D buckets:** each line goes to one of 3 paths drawn at alpha 0.6/0.8/1.0 and width 0.8/1.02/1.24 ×.
  *Why:* varied lines at the cost of 3 `stroke()` calls instead of one per dash.
- **Seeded by the item id:** one PRNG (mulberry32) seeded from a hash of the item's unique id picks dye, details and all
  jitter; the canvas is cached by id + size. *Why:* two swords of one kind differ, yet an item looks the same every time.
- **Finish with paper tooth:** a few thousand tiny ink and paper specks at 2–7 % and 20–55 % alpha.

## Minimal code
```js
function noise1(r){ const t = Array.from({length:64}, () => r()*2-1);
  return x => { const i = Math.floor(x), f = x-i, s = f*f*(3-2*f), a = t[(i%64+64)%64], b = t[((i+1)%64+64)%64]; return a+(b-a)*s; }; }
function penRun(ctx, pts, closed, width, color, alpha, wob, r){
  const bend = noise1(r), press = noise1(r), out = [], n = pts.length;
  for (let i = 0; i < n; i++){ const a = pts[Math.max(0,i-1)], b = pts[Math.min(n-1,i+1)];
    const tx = b.x-a.x, ty = b.y-a.y, l = Math.hypot(tx,ty) || 1, o = wob*bend(i*0.09);
    out.push({x: pts[i].x - ty/l*o, y: pts[i].y + tx/l*o}); }
  if (closed) for (let i = 1, e = Math.min(n-1, 2+Math.floor(r()*4)); i <= e; i++)
    out.push({x: out[i].x + (r()-0.5)*wob, y: out[i].y + (r()-0.5)*wob});      // overshoot past the start
  ctx.strokeStyle = color; ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = 0; i < out.length-1; i += 6){
    ctx.globalAlpha = alpha*(0.84 + 0.16*press(i*0.05+7)); ctx.lineWidth = width*(0.74 + 0.2*(press(i*0.04)+1));
    ctx.beginPath(); ctx.moveTo(out[i].x, out[i].y);
    for (let j = i+1; j <= Math.min(out.length-1, i+6); j++) ctx.lineTo(out[j].x, out[j].y);
    ctx.stroke(); }
}
function lay(ctx, box, gap, ang, density, keep, color, alpha, width, r){
  const dx = Math.cos(ang), dy = Math.sin(ang), cx = (box.x0+box.x1)/2, cy = (box.y0+box.y1)/2;
  const R = Math.hypot(box.x1-box.x0, box.y1-box.y0)/2 + gap, seg = gap*2.4, paths = [new Path2D(), new Path2D(), new Path2D()];
  for (let s = -R; s <= R; s += gap){ if (r() > density) continue;
    const o = s + (r()-0.5)*gap*0.6, bx = cx - dy*o, by = cy + dx*o, p = paths[Math.floor(r()*3)];
    for (let t = -R - r()*gap*2, on = false; t < R; ){ const t2 = t + seg*(0.7 + r()*0.6), m = (t+t2)/2;
      if (keep(bx+dx*m, by+dy*m) > r()){ if (!on) p.moveTo(bx+dx*t, by+dy*t);
        p.lineTo(bx+dx*t2 + (r()-0.5)*gap*0.18, by+dy*t2 + (r()-0.5)*gap*0.18); on = true; } else on = false;
      t = t2; } }
  ctx.strokeStyle = color; ctx.lineCap = 'round';
  paths.forEach((p, i) => { ctx.globalAlpha = alpha*(0.6+i*0.2); ctx.lineWidth = width*(0.8+i*0.22); ctx.stroke(p); });
}
// Shape: ctx.clip(path); fill at 0.2 alpha; lay(base, keep = () => 0.93); lay(deep, keep = toward-shadow ramp);
// then penRun of the outline in ink at full alpha, and on ~40 % of shapes a faint second pass (0.32 alpha, 1.8× wobble).
```

## Knobs
Hatch gap 1.25–2.8 device px (clamped, so small icons do not fill solid); line width ~0.62 × gap; pen 0.95–2.6 px;
slant about −62° (match the 3D page); shade keep `smooth(-0.2, 0.5, offset · light)`; rarity halo: the same `lay`
with a radial `keep` in the rarity colour at ~0.34 alpha.

## Cost
Low once cached: a 100-unit icon is a few hundred strokes, ~1–3 ms to draw. Draw on demand and cache by id and pixel
size; clear the cache past ~300 entries.

## Pitfalls
- Units in canvas pixels instead of icon units: a 32 px and a 128 px icon of one item look like different drawings;
  compute gap, pen and wobble from the scale and clamp them in device pixels.
- Seeding from the item's kind only: every iron sword is identical; seed from the unique id.
- `Math.random()` in the draw: the icon changes on each redraw (inventory reopen).
- Pure white highlights or a white background: the paper colour is the lightest value.

## How to verify
Render the same item twice: pixel-identical. Render two items of one kind: visibly different details. Render one icon
at 32, 64 and 128 px: hatch spacing in device pixels stays within the clamp; nothing fills solid at 32 px.
