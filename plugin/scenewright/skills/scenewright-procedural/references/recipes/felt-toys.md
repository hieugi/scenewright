# Felt and handmade toys: shapes that read, stitches, one-piece letters

Read this when: a scene is made of felt, appliqué, plush or sewn toys (a baby mobile, a kids' app, a craft title), or
felt reads as shiny plastic, a toy is mistaken for another object, stitches look like ladder rungs or ruler ticks, or
felt letters show seams where their strokes overlap.
Owner: scenewright-procedural (shapes, stitches); the felt surface itself is `scenewright-materials`.

## When to use
Code-built toys seen whole and small (a phone frame, a mobile at room scale), in a soft handmade style. Not for a
close-up fabric study (fibre detail is `scenewright-materials` `references/closeup.md`).

## Principle and why
- **The silhouette names the object at phone size.** Check each toy as a 64 px silhouette; the defining feature must
  survive. Rounded rays read as a flower and pointed rays, all curving the same way round, as a sun; a pod-shaped
  flame under a body reads as a fish's tail, a separate two-colour flame as a rocket. *Why:* a felt sun with soft
  round rays was read as a flower; at small sizes only the outline carries the meaning.
- **Cute through proportion, not a face by default**: plump round bodies, rounded fins and short limbs. A face is a
  choice for the brief; ask. A single eye or a porthole drawn as an eye was disliked.
- **Stitches run along the outline**, a little inside the edge (5–10 % of the piece's size), evenly spaced, with a
  small hand wobble. Never across a stroke's width or down its middle: rows of short crossings read as ladder rungs
  or ruler ticks, not sewing. A blanket stitch stays short and only crosses the very edge.
- **Letters are one piece of felt each**: the union of their strokes as one signed-distance field with a small smooth
  minimum (fillet), extruded once, with the stitch on that one outline. *Why:* strokes built as separate cords showed
  seams, slash marks and cracks wherever a stem met a bowl.
- **Everything on a turning piece is flush with it**: stitches, appliqué and dots share the piece's transform and lie
  on its surface (under 1 mm proud at toy scale). *Why:* stitches on a separate transform poked in and out of a turning
  moon "like eyebrows", up to 21 mm proud.
- **Felt is matte fabric**: roughness near 1, a soft sheen at grazing angles, a fibre bump, and a thin fuzz shell whose
  opacity rises at the silhouette; a stuffed piece domes like a pillow and bends round, never creasing to a line.

## Minimal code
```js
const seg = (px, py, a, b) => { const dx = b[0]-a[0], dy = b[1]-a[1], l2 = dx*dx + dy*dy || 1;
  const u = Math.max(0, Math.min(1, ((px-a[0])*dx + (py-a[1])*dy) / l2)); return Math.hypot(px-a[0]-u*dx, py-a[1]-u*dy); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h*h*k*0.25; };
// one letter = one field: capsules of half-width w along each stroke, joined by a smooth minimum (fillet k)
function letterField(strokes, w = 0.06, k = 0.03) {
  return (x, y) => strokes.reduce((f, s) => { let d = Infinity;
    for (let i = 1; i < s.length; i++) d = Math.min(d, seg(x, y, s[i - 1], s[i]));
    return smin(f, d - w, k); }, Infinity);
}
// march the field to one outline (marching squares at ~1/200 em), extrude it once (ExtrudeGeometry with a bevel),
// then place the running stitch on the outline offset inward: field(x, y) = -inset, one dash every pitch along it
```

## Knobs
- Stroke half-width 0.05–0.07 em, fillet `k` 0.02–0.04 em (larger fills counters: an "s" turns into an "8").
- Stitch inset 5–10 % of the piece, dash 60 % of the pitch, wobble ±2 % sideways and ±8° in angle, thread a shade
  darker or lighter than the felt (never black).
- Pastel felt with an edge of the same hue a few steps darker keeps letters legible on pastel grounds (contrast ≥ 3).

## Cost
Fields are built once at load (a word of 5 letters: a few ms). Stitches: merge all dashes of a piece into one mesh.

## Pitfalls
- Terminals that come close to another stroke fuse once thickened; shorten them before raising the width.
- A stem ending inside a bowl must stop short of the bowl's outside, or its round end pokes out as a knob.
- Stitches drawn in a separate pass at a fixed screen offset drift off the felt when the piece bends or turns.

## How to verify
1. A sheet of every toy as a 64 px black silhouette, shown to a critic who names each object; a wrong name is a fail.
2. Turn each piece through 360° in frames: the farthest point of any stitch from its felt surface stays under 1 mm.
3. A close still of every letter: no inner outline where strokes meet; counters stay open.
