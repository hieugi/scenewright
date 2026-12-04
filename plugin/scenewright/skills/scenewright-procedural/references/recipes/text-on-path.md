# Text along a path (and glyph clouds that morph between shapes)

Read this when: lettering must run along a curve, circle, logo outline or SVG path, scroll along it, or a cloud of
glyphs/points must morph from one shape into another.
Owner: scenewright-procedural. Related: `references/canvas-type.md` (arc-length tables, glyph cache, batching),
`references/animation-video.md` (arc length for camera splines).

## When to use
Canvas 2D typography and point clouds. In WebGL the same arc-length table drives instanced glyph quads from an atlas.

## Principle and why
- **Sample the path once:** `getPointAtLength` every few pixels gives a polyline; a jump larger than several steps marks
  a new subpath (letters of a logo are separate outlines) and must break the line. Keep a cumulative length table and
  find any distance by binary search: position plus tangent angle in O(log n), no per-frame path calls.
- **Quantise glyph rotation** to a fixed number of steps (for example 64 per turn). Browsers cache rasterised glyphs by
  transform; continuous angles miss the cache every frame. Small text loses nothing visible; large text needs more
  steps.
- **Reuse strings and fonts:** pre-build the colour strings (one per alpha step) and group glyphs by font size so
  `ctx.font` is set a few times per frame, not once per glyph. Measure advances once.
- **Morph between shapes** by pairing points after sorting each set by polar angle around its centre: the cloud
  rotates into the new shape instead of scrambling.

## Minimal code
```js
function samplePath(pathEl, step = 2) {
  const total = pathEl.getTotalLength(), subs = [];
  let cur = null, prev = null;
  for (let s = 0; s <= total; s += step) {
    const p = pathEl.getPointAtLength(s);
    if (!cur || Math.hypot(p.x - prev.x, p.y - prev.y) > step * 6) subs.push(cur = { pts: [], len: [0] });
    else cur.len.push(cur.len.at(-1) + Math.hypot(p.x - prev.x, p.y - prev.y));
    cur.pts.push(p); prev = p;
  }
  return subs;
}
function at(sub, d) {                                      // position + angle at distance d along one subpath
  const { pts, len } = sub; let lo = 0, hi = len.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] < d) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], t = (d - len[lo]) / Math.max(1e-6, len[hi] - len[lo]);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}
const STEPS = 64, q = a => Math.round(a / (2 * Math.PI) * STEPS) * (2 * Math.PI / STEPS);
function drawAlong(ctx, sub, text, offset, advance) {     // advance[] measured once per glyph
  let d = offset;
  for (let i = 0; i < text.length; i++) {
    const p = at(sub, (d + advance[i] / 2) % sub.len.at(-1));
    ctx.setTransform(1, 0, 0, 1, p.x, p.y); ctx.rotate(q(p.ang)); ctx.fillText(text[i], -advance[i] / 2, 0);
    d += advance[i];
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
```

## Knobs
Sample step 1–3 px, subpath break 5–8 steps, rotation steps 48–128, letter spacing in path units. Scroll speed from
real time, in pixels per second.

## Cost
Low once sampled. The expensive parts are per-frame `getPointAtLength`, `measureText` and `ctx.font` changes: all
moved out of the frame loop here.

## Pitfalls
- Closed paths: wrap distances modulo the subpath length or glyphs bunch at the seam.
- Without the subpath break, glyphs jump across gaps between letters of the logo along a straight "bridge".
- Rotation quantised too coarsely shows steps on large text; scale `STEPS` with font size.
- With DPR scaling, multiply the base transform by DPR in `setTransform`, not only the canvas size.
- Place **grapheme clusters**, not code points: `normalize('NFC')` then `Intl.Segmenter`, or a combining mark becomes
  a glyph of its own. Use fonts that cover the language (`canvas-type.md` §12): Georgia lacks the Vietnamese letters
  with two marks and the browser composed them from a fallback, splitting the marks off (demo 11).

## How to verify
Screenshot: text follows the curve with even spacing, no glyphs on gaps between subpaths, no visible angle steps.
Profile a 10 s run in the browser: no `getPointAtLength` calls inside the frame.
