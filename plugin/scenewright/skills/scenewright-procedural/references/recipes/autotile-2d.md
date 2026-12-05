# Autotile for 2D tile maps: edge pieces chosen from the neighbours, tiles drawn in code

Read this when: a 2D grid level (cave, dungeon, platformer ground, top-down walls, water) needs edges, rims and
corners that follow the shape of the map automatically, with every tile drawn in code instead of a tileset image.
Owner: scenewright-procedural. Related: `pixel-art-dither.md`, `wfc.md` (generating the map itself), `characters.md` §1.

## When to use
Any map stored as a grid of cell types. Placing edge pieces by hand (or by per-cell flags in an editor) breaks as soon
as the map is generated or edited; a neighbour mask never does.

## Principle and why
- **4-bit mask:** for each solid cell, set a bit for each same-type neighbour: up 1, right 2, down 4, left 8. The 16
  values pick the edge piece: which sides get a rim, which get a shadow, which stay flat.
- **8-bit mask when inner corners matter:** add the diagonals, but count a diagonal only when both adjacent sides are
  set. That folds 256 cases into the standard 47 pieces.
- **Draw the pieces, do not load them:** each piece is a function of (mask, variant seed) that paints a tile into an
  offscreen atlas: base fill, a lit rim on exposed top edges, a darker lip on exposed bottoms, speckles from a hash.
  Build the atlas once per palette; the map draw is then one `drawImage` per visible cell.
- **Variants by hash:** a few seeds per mask (hash of the cell coordinates) break repetition without random flicker.

## Minimal code
```js
const solid = (x, y) => map[y]?.[x] === WALL;
function mask4(x, y) {
  return (solid(x, y - 1) ? 1 : 0) | (solid(x + 1, y) ? 2 : 0) | (solid(x, y + 1) ? 4 : 0) | (solid(x - 1, y) ? 8 : 0);
}
function paintTile(c, m, seed, T) {                       // c: atlas context, already translated to the slot
  const rnd = mulberry32(seed);
  c.fillStyle = PAL.rock; c.fillRect(0, 0, T, T);
  for (let i = 0; i < 6; i++) { c.fillStyle = PAL.rockDark; c.fillRect((rnd() * T) | 0, (rnd() * T) | 0, 1, 1); }
  if (!(m & 1)) { c.fillStyle = PAL.rim;  c.fillRect(0, 0, T, 2); }        // open above: lit rim
  if (!(m & 4)) { c.fillStyle = PAL.lip;  c.fillRect(0, T - 2, T, 2); }    // open below: dark lip
  if (!(m & 8)) { c.fillStyle = PAL.side; c.fillRect(0, 0, 1, T); }
  if (!(m & 2)) { c.fillStyle = PAL.side; c.fillRect(T - 1, 0, 1, T); }
}
const VARIANTS = 3, atlas = new OffscreenCanvas(16 * T, VARIANTS * T), ac = atlas.getContext('2d');
for (let m = 0; m < 16; m++) for (let v = 0; v < VARIANTS; v++) {
  ac.save(); ac.translate(m * T, v * T); paintTile(ac, m, m * 31 + v, T); ac.restore();
}
// draw: const m = mask4(x, y), v = hash2(x, y) % VARIANTS; ctx.drawImage(atlas, m * T, v * T, T, T, sx, sy, T, T)
```

## Knobs
Tile 8–16 px; 2–4 variants per mask; rim 1–2 px; for ground that grass grows on, paint tufts only when the top is open;
water uses the same mask for foam edges.

## Cost
Low: the atlas is a few hundred `fillRect`s once; drawing is one blit per visible cell. Cache the mask per cell and
recompute only around edited cells.

## Pitfalls
- Counting diagonals without both sides set gives 256 pieces and wrong inner corners: fold to 47 or stay at 4 bits.
- Cells outside the map: decide once whether the outside counts as solid (closed caves) or empty (floating islands).
- Variant chosen by `Math.random()` at draw time flickers every frame: hash the coordinates.
- Atlas drawn with smoothing on, or blitted at fractional positions, bleeds neighbouring pieces: smoothing off, round.

## How to verify
Render a test map containing every 4-bit case (a plus, an L, a U, single cells, a 1-wide corridor) and compare with
the expected rim and lip on each side. Edit one cell at run time: only that cell and its four neighbours change.
