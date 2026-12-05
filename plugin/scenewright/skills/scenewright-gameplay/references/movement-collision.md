# Movement and collision: character controller, sliding, walk field, wall vs pole

Read this when: a character moves through a world it must not pass through, gets stuck "where there is room", walks
through houses, falls through bridges, or snags on posts.

Contents: 1 Kinematic controller · 2 Sliding and following an outline · 3 Walk field · 4 Wall, pole or ledge ·
5 Collision data · 6 Checks

## 1. Kinematic controller

- The player is a **kinematic capsule or circle** moved by the controller, not a physics body: velocity is chosen by the
  game (acceleration toward the stick's target speed, turn rate limits, gravity shaping), then collision resolves the
  move. Numbers per motion style: `scenewright-animation` `references/game-feel.md`.
- Approach target speed at a constant rate (e.g. 17–30 units/s² for snappy, half for calm) rather than an exponential:
  start and stop then take a known time (0 → 90 % in ~0.13 s snappy).
- Ground snap: after the move, probe down by the step height; if ground is within it and the slope is walkable, stick
  to it (no bouncing down stairs). Mark surfaces that must be ignored by the snap (overhangs, awnings).
- Publish what the animation needs as a semantic state (mode, grounded, time in state, landing severity, contact
  normals): `scenewright-animation` `references/runtime.md`.

## 2. Sliding along obstacles

- When the full move is blocked, try a fan of headings either side of the desired one (≈ 0.6 / 1.05 / 1.45 rad) and
  take the first free one, keeping **at least ~60 % of the speed** along the obstacle.
  *Why:* stopping dead against a fence read as "stuck where there is room" (papertrails, MIT).
- Held against the same obstacle for ~0.3 s: **follow its outline** (keep a hand on the wall) for at most a few body
  lengths at ~0.8× speed; if stuck again, flip direction once, then stop.
- Against a thin pole, steer round it along the tangent and keep speed; against a wide wall, slide or (if the moveset
  has it) wall-run / mantle (§4).

## 3. Walk field for decks, bridges and stairs

Every walkable construction exposes `heightAt(x, z)` → `null` (not mine), a floor height, or a large value (wall at this
point). The controller asks all constructions near the foot and takes the **highest floor below head height** whose
rise from the current floor is under the **step limit** (~0.2 of the hero's height); a "wall" value blocks.
- Sample the foot as a small circle (radius ≈ half the feet span, ~8 points), not a point, so the hero cannot squeeze
  between two posts.
- Rules for "under vs into": walking under an arch is allowed when the opening is above head height; a house's walls
  return "wall", its open door returns the threshold floor.
- `why(x, z)` names what blocks a point (which construction, wall/step/gap): print it in `__check()` when a probe
  stalls.
*Why:* one construction spec driving both rendering and collision removed "walking through houses" and "stuck in the
open" together (papercraft, MIT; stalls in a scripted walk 12 → 1).
- **Shallow water as a surface, not a wall:** wadeable water is a walk-field surface with a speed factor (~0.5) and a
  sink depth (the ground plane then cuts the legs into a waterline for free); click-to-walk routes with a per-cell cost
  (`gridAStar(..., { cost })`, water ≈ ×8) so a nearby bridge still wins and a lone ford is waded. Deep water (ponds)
  may stay blocking, or be wadeable too (the user's choice in demo 09); ice is a separate walkable surface with no
  ripples and a quieter step. Footfalls in water fire ripple rings and a wading sound (procedural `stylized-post.md` §12,
  `scenewright-audio` `references/music-events.md` §11). *Why:* the user found long rivers without bridges tedious
  (demo 09); papertrails blocks all water.

## 4. Wall, pole or ledge

Cast a small fan of rays ahead at knee, chest and head height (3 × 3); call it a **wide wall** when most of them agree
on one plane (e.g. ≥ 5 of 9), a **pole** when only the centre ones hit. Obstacle height (from a downward ray beyond the
top) picks the move: vault below ~1.2× hip height, mantle up to ~0.8× hero height above the hands, wall-run or climb
above that. Keep the thresholds in one table next to the moveset.

## 5. Collision data

- Emit collision primitives **while building** the world (boxes, cylinders, ramps, height fields), stored in flat typed
  arrays on a uniform grid and walked with a 2D DDA for rays: `scenewright-procedural` `references/scene-assembly.md`.
- Flags per primitive: `overhang` (ignored by ground snap), `blockOnly` (blocks walking, not camera or aim rays).
- Instanced props: a cached height field per model/scale is cheaper than per-triangle tests.

## 6. Checks

- Scripted walk probes (`references/systems.md` §5): walk to N targets across the level; report stalls (> 0.6 s without
  progress), penetrations after a step, falls through floors; `__check().gameplay.probes`.
- Re-run the probes after **every content change**: new props broke walking more than code changes did.
