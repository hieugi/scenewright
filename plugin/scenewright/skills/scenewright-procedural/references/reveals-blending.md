# Reveals and look blending for streamed and fixed worlds

Read this when: streamed content should rise in on approach instead of popping in, looks blend between biomes or day and night, or a fixed scene builds up or is revealed by a scan.

Split from `variants.md` (same section numbers; the other sections are there).

Contents
11. Reveal on approach instead of popping in (streamed worlds)
12. Look blending between biomes and day/night
13. Build-up and scan reveals for a fixed scene

## 11. Reveal on approach instead of popping in (streamed worlds)

For endless or streamed worlds (WFC tiles, `wfc.md`; terrain chunks; city tiles), new content should **arrive**, not
appear. The pattern below is from papertrails (MIT, by Shikhar), where tiles fold up out of a printed page; the same
schedule works for plants growing, buildings rising out of the ground, or props dropping in.
- **Where:** content rises inside a reveal circle centred **ahead of the player** along the movement direction (1.35
  tiles ahead), plus a small circle around the player. Allow a grace distance before anything changes, so standing
  still and turning do not ripple the world.
- **Size the reveal from what the camera sees:** compute the ground area in frame at the default camera and keep the
  rising ring inside it (a third or so of the far frame still flat, shown as the printed plan), so the reveal is seen
  in full. *Why:* in demo 09 round 2 the radius was widened to 4.4 tiles for the wider view and every tile in frame was
  already up; the user noticed the effect had disappeared. 2.3 tiles around a centre 1 tile ahead fixed it. Check
  with a frame run while walking.
- **When:** each cell waits `distance × 0.055 s ± 0.035 s` (seeded jitter) so a ring ripples outward from the player
  instead of the whole circle jumping at once; the pieces of one cell start over ~0.34 s.
- **Budgets per frame:** at most ~4 new cells spawned and ~6 rises started; the rest wait their turn. *Why:* spawning
  and rising cost CPU (matrices, batching) and the ripple hides the queue.
- **Motion:** a spring, not a tween: rises in ~0.25 s, overshoots by 8–15 %, settles in 0.6–1.1 s; folding away is
  softer and ends with a small bounce. Integrate at a fixed step (1/240 s) with an accumulator and interpolation, so it is
  identical at any frame rate. The spring itself: `scenewright-animation` `references/game-feel.md` (calm style, hinge spring).
- **Hysteresis everywhere:** fold back only past the reveal radius + ~0.35 tiles, rows behind the heading close at 2.6
  rows and reopen only under 2.1, and a cell may not flip again within a minimum interval. *Why:* without it, cells on
  the boundary flicker up and down as the player wobbles.
- **Nothing pops:** the distance shows a **flat printed twin** of every cell: render each tile type top-down once at
  load into a texture array (layer per tile and per folded state), and draw the ground as one quad whose shader picks the
  layer per cell from a small data texture (tile, rotation, state). A tile then rises from exactly the picture that was
  already there. Bake size 256 px per tile on the light profile (512 px costs ~115 MB with mips). Cells not yet
  "inked" can show a faint plan that fills in over ~0.45 s just before the rise.
- **Never rise through the player:** a cell the player is standing on waits (up to a short maximum) before rising.
- **Pop-up pieces fold flat, not over.** Folded, every face lies in the page plane, printed side up; a box piece (a
  house) collapses as a parallel fold: front and back walls hinge about their base edges and stay parallel, the sides
  and gables shear, the roof rides on top. That is one affine map in the instance matrix (`y' = y·cos φ`,
  `z' = z − y·sin φ`) driven by the hinge spring. Layer the flat faces by their risen height (ε ≈ 0.005) so folded
  pieces never z-fight. *Why:* the user saw round-6 houses "just lying down" (demo 09); papercraft `mechanisms.md`
  `variants.md` §4, `variants.md` §7 (MIT). Use the same shear for **every** standing card: a hinge rotation leaves the crossing card of a slotted
  tree standing like a fin, while the shear lays both flat and keeps them touching only along the slot (the user saw
  "folded" trees that were not flat, demo 09 round 8b); nudge the two crossing halves above and below the front card.

## 12. Look blending between biomes and day/night

When a world has regions with their own look (desert, snow, forest; districts of a city), the look must blend by
**where the player is**, not switch at a border.
- **Regions:** a jittered Voronoi diagram on a coarse grid (sites every ~11 tiles, jitter ±0.35 of the pitch) with a
  gentle domain warp (amplitude ~3 tiles) for wobbly borders. Fix the start site and its four neighbours so every region
  lies within ~12 tiles of the start (the player sees the variety early).
- **Weights:** `w_b = exp(-(d_b - d_min) / soft)` over the distance `d_b` to each region's nearest site, normalised
  (soft ≈ 1.6 tiles); also expose "distance to the nearest border" for effects that should only appear deep inside.
  Smooth the weights over time around the player, so a teleport or a fast run does not snap the look.
- **One writer for the look:** every frame compute each look value (light colours and intensities, fog, grade,
  depth-of-field, background) as `lerp(Σ w_b · DAY[b], Σ w_b · NIGHT[b], night)`, blending colours in linear RGB, and
  write it into the shared config the renderer reads. The start region's day values are the pristine config (`variants.md` §1: the
  approved look is one point); other regions and night only **override** keys. *Why:* one function keeps every
  combination valid, and region × time-of-day stays N + M tables (`variants.md` §2), not N × M.
- **Printed or baked colours** (atlases, ground prints) get a per-region 3 × 4 affine colour matrix in the shader (hue
  rotation about the luma axis, saturation, tint), blended with the same weights; mask out colours that must not shift
  (near-black ink, water).
- **Feeding biome weights to shaders and placement:** a small texture (one texel per tile, re-centred on the player)
  carries the weights to the ground shader; each placed piece **draws its biome by weight at its own position**, so a
  border mixes pieces instead of drawing a line. Separate incompatible neighbours (desert next to pine wood) with a buffer biome (farmland) in the
  site layout or a border reads as a mistake (cacti at the edge of a pine wood in demo 09 round 4).
- **Past four biomes** pack weights into a second texture and normalise over all of them in the ground shader; keep the
  "must not border" rule as a list per biome (rainforest–snow, spring–desert, pine–desert in demo 09), each resolved
  with a buffer biome and counted in `__check()`.

## 13. Build-up and scan reveals for a fixed scene

§11 is for streamed worlds. A fixed scene (a landmark, a product, an intro) can show itself being made instead:
- **Construction by a clipping plane.** One `THREE.Plane` (normal pointing down, constant rising over time) shared by the
  `clippingPlanes` of **every** material of the object, `renderer.localClippingEnabled = true`. The object grows from the
  ground up; cut faces are open, so put an emissive or darker band just under the cut (`smoothstep` on world height in a
  shader patch) and, for buildings, show scaffolding that is removed above the cut. Shadows: give the depth material the
  same plane, or the shadow shows the finished object.
- **Scan pulse.** Discard fragments outside a sphere whose radius grows over time; make the front wavy with two slow
  sines on angle, and draw a thin bright rim (`1 − smoothstep(0, w, abs(d))`) at the front. Run a wireframe or point
  version slightly ahead and the solid surfaces a short lag behind, so the eye reads "scanned, then filled in".
- Both are functions of `t` (`?t=` and `__renderAt` work), both end in the exact approved scene (assert in `__check()`
  that the reveal parameter reached its end and no material still clips).
- Cost: clipping is per fragment and nearly free; discard disables early depth tests on some GPUs, so switch the scan
  shader variant off once the reveal has finished.
