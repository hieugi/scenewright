# Changelog — 10 · Painted cottage

Review rounds, newest first. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 1 (rounds r0–r6 of the build) — scenewright v0.23 era, published as a demo with scenewright v0.35.1 (user score 7/10)

### Changes
- Built from one 3/4 perspective picture (no orthographic views, so no silhouette IoU gate): a main block with a
  curled saddle roof, two side wings with pointed gables, two dormers, three pointed double doors with plank hoods,
  stone plinth and chimneys. Each roof tile is its own piece with a hand-painted gradient and lit bevel; wood has code
  grain; everything baked to textures with Cycles CPU and exported as one GLB (70 668 triangles, 9 draw calls).
- Seven build rounds (r0–r6) compared against the reference with Cycles renders and clay views; then a Three.js viewer
  with dusk, night and day light and Neutral tone mapping (ACES pulled the orange toward pale yellow).

### Review
- User: **7/10**, "acceptable for a game like a runner, where objects pass quickly on screen".
- Notes: in a hand-painted fantasy style, tiles could be painted as colour patches on a simple roof rather than modelled
  one by one (lighter and more cartoon-like); modelled tiles are fine as long as they are laid tightly (the roof sheet
  showed between sparse tiles and tiles looked detached).
- **Seams let the viewer see inside** when orbiting in Three.js: roof cells hidden by their centre left a ragged edge
  along the valleys, and wall tops sat lower than the curved roof.
- Some parts were misread from the picture (porch hoods, doors, dormers, wing proportions); fixable.

### Skill updates (scenewright v0.35.1)
- `scenewright-models` `references/blender-modeling.md` §6: a see-through check for closed shells (orbit with a light inside the
  model; hide cells by footprint, raise wall tops to the roof), and reporting guessed faces and per-axis size error when
  only one picture exists.

### Not yet in the skills
- Painting tiles as patches vs modelling them: the user decided **not** to put the hand-painted style into
  the skills; offer an A/B instead if it comes up.
