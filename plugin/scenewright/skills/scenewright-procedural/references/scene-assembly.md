# Placing objects in a scene: no overlaps, resting on supports, composition

Read this when: you place objects: no overlap or floating, prop composition, collision for large worlds, density of top-down worlds, seeded streams that survive edits.

For any scene with many hand- or rule-placed objects: rooms, studios, set tables, streets, interiors.

From the pizza-studio demo (`demos/05-pizza-studio`), graded blind A/B: the no-skill version had "objects overlapping, a
wall through the computer desk, a lamp stand through the backdrop"; the skill version had "a light through the chair". The
no-skill version won on "nicer arrangement of objects on the table".

Contents
1. Every object has a collision footprint
2. Rest on supports: no floating, no sinking
3. No overlaps: automatic check and fix
4. Prop composition
5. Collision for large worlds
6. Density and composition of a world seen from above
7. Seeded streams that survive edits
8. Things in water: a floating hull displaces the water

---

## 1. Every object has a collision footprint

While building each object (builder, `geometry.md` §3), record a simple collision shape (AABB/OBB box, capsule or sphere), its
kind (furniture, equipment, prop, wall) and its support. One list serves three jobs:
- overlap checks at build time (§3);
- camera collision (`camera.md` §4);
- stacking objects (§2).

Thin objects (lamp stands, tripods, chairs) get **per-part** shapes: capsules for legs, a box for the seat. One box around the
whole chair is too coarse and fills the space between legs.

## 2. Rest on supports: no floating, no sinking

- Each object declares what it stands on (floor, tabletop, board, plate). Its `y` is **computed** from the support height (ray
  down, or top of the support's collider), never typed in. In the pizza-studio test an onion floated above the table and a
  board handle stuck into a tomato.
- Round or uneven objects (tomato, lying bottle, onion) sit with their lowest point on the support, plus a slight seeded
  rotation so they don't look machine-stacked.
- Objects on objects (basil on pizza, knife on board) follow the same rule, bottom to top.
- Contact points need a **contact shadow** (`scenewright-lighting` `references/shadows.md` §6), or objects look pasted on.

## 3. No overlaps: automatic check and fix

- After placement, **check every pair** of shapes (OBB–OBB, capsule–box). Overlap beyond tolerance (e.g. 5 mm for props, 2 cm
  for furniture) is an error, except allowed contacts (object with its support).
- **Auto-fix when possible:** push the smaller object out along the least-overlap direction, or re-place with another seed.
  Otherwise log both names to the console.
- **Clearance for equipment:** lamp stands and tripods need free floor, away from table and chair legs and backdrop edges;
  walls and backdrops never cut through furniture. Place equipment by **lighting role** (key at 45°, rim behind), then push to
  the nearest free spot.
- A check mode (`?check=1` or the API) prints the overlap list for automated checks. It must be empty before delivery.

## 4. Prop composition

From food and product photography styling:
- **Hero product** at the strongest spot (near a rule-of-thirds intersection of the main frame), brightest and sharpest.
- **Props in odd groups** (1, 3, 5), varied heights, triangular arrangement, foreground and background layers overlapping *in
  depth* (never geometrically).
- **Leading lines** toward the product (tomato vine, napkin, knife handle pointing at the pizza), plus empty space to rest the
  eye.
- Props don't compete for light: more muted colours, further from the key light.
- Controlled randomness: seeded position and rotation around a hand-set layout, never uniform scatter.

## 5. Collision for large worlds

When the player walks, climbs or flies through a big generated world (a city, a forest, a tile world), §1's list of boxes
grows to tens of thousands of shapes. From a browser city game case study (untested here):
- **Emit the collision primitive together with the triangles**, in the same builder call: box, cylinder or cone frustum,
  ramp (stairs, slopes) and height field. *Why:* the collider can never drift from what is drawn, and nothing has to
  rediscover shapes from meshes later.
- **Flags per primitive:** `OVERHANG` (awnings, bridges seen from below: ignored when snapping the player to the ground
  beneath) and `BLOCKONLY` (blocks walking but not rays or the camera: railings, low fences).
- **Store in flat typed arrays** in a uniform grid (cells ~24 m for a city; ~2–4 tiles for a tile world) and walk rays
  with a 2D DDA through the cells. *Why:* fixed-size typed arrays avoid millions of small objects (memory, GC) and a DDA
  touches only the cells a ray crosses.
- **Instanced props** (benches, trees, cars) get one height field per model rasterised from its triangles (a few cm per
  texel), cached per model, rotation and scale; instances reuse it.
- For tile worlds, a walk field per tile is often enough: each walkable piece answers `heightAt(x, z)` (null = nothing,
  a number = floor, huge = wall), the highest answer wins; see `scenewright-gameplay` for walking rules.

## 6. Density and composition of a world seen from above

Diorama, tile and top-down worlds read as "a flat map with a few scattered pieces" unless they are dense. Numbers from
papercraft (an agent skill for pop-up paper worlds, MIT, by Shikhar), measured on its shipped frames; a starting point
for any stylised top-down or tilt-shift world:
- **100–250 pieces in frame**, of about 20 kinds, in **groups of 4–8 different pieces around an anchor** (a house with
  a tree, a fence and a cart; a rock with grass and a flower). Never an even scatter.
- **At most 3 identical pieces in view** (vary by seed: 4–6 variants per kind).
- The sharp, central band of the frame is **at most ~55 % bare** ground; clearings go mostly outside it.
- **One leading line** of the world's own (a path, a river, a wall) that bends at least twice in frame.
- **Landmarks by hand first, then fill:** place the few landmarks deliberately, then fill with slow noise-driven groups,
  keeping a candidate only if the camera can see it (do not spend pieces behind hills or under the frame edge).
- **Count per streamed tile, not per frame**, so streaming keeps the density: under a long lens at ~30° a tile about
  1.5 hero-heights wide on a side needed 20–30 pieces (groups of 4–8 plus low tufts along path edges) to bring the bare
  share from 72 % to 45–50 % (demo 09 round 2).
- **Break the tile grid at three levels:** roads that bend inside a tile (offset and slope zero at tile edges and centre,
  so seams stay continuous), a slow seeded noise field spanning several tiles for drifts of trees and clearings, and a
  per-lot jitter of position and yaw for houses and yards. *Why:* critics read the round-5 diorama as "a regular grid,
  a game map" (demo 09).
- **A land that "has no X" converts every tile that could still hold X** (a house tile becomes a glade, a pond grows over)
  and counts X in `__check()` (must be 0); a low tile weight alone still lets X through.
- **Ambient life is a rare event at strong anchors:** only the few biggest clusters qualify (e.g. ≥ 5 flower pieces
  within ~1 unit, top 3 in the live area), in seeded time windows (20–40 s on, 60–100 s cycle), so most of the time there
  is none; variants come from one near-white print tinted per instance (size band from the ratio table, 5–6 palettes).
  Day animals leave at dusk (sheep and hens roost; foxes, hares, ducks may stay). *Why:* the user found the butterflies
  "too many" and saw sheep at night (demo 09 round 8b).
- **Ambient life is sparse and tied to anchors:** butterflies at about one flower bed in five, reeds on some bank cells
  and in shallow water, fireflies only at night and not in rain. Everywhere at once reads as noise.
- **Street furniture belongs to what it serves:** lamps stand on the verge just outside the road band, following the
  bend, alternating sides, never in yards, on the road or in water; never placed relative to houses. *Why:* the user
  saw lamps around houses and called it wrong (demo 09 round 8).
- **Small details with a little motion make the frame feel lived in:** chimney smoke, washing lines and bunting that
  sway, a turning windmill, fireflies at night, footprints that fade in snow, icicles, a well with a bucket. Each kind
  goes in the ratio table, the shared instanced mesh and the intersection solver. *Why:* the user named the
  original's small animated details as what made it feel lively (demo 09 round 7).
- **Variety beats count once the frame is full:** after density was fixed, the next tells were one foliage pattern on
  every tree and two identical house models; give each kind 4–6 silhouettes and prints, and each building a few
  parametric variants (width, roof pitch, chimney, porch) before adding more pieces.
- **One ratio table against the hero** for every kind (creatures, props, buildings, trees), and every size read from
  it, so resizing the hero rescales the world. Toy-readable starting points in hero heights: sheep ~0.6, fox ~0.5,
  duck or hare ~0.35–0.4, camel ~1.3, snowman ~0.95, bench or barrel ~0.5, lamp post ~1.6, cottage ridge ~2, trees
  1.75–2.6. *Why:* demo 09 enlarged the hero in round 3 and left the creatures and snowmen behind; the user saw it at
  once. A `?lineup=1` view (one of each kind beside the hero) makes the check a single frame.
- **Chunky pieces:** the hero is 6–10 % of frame height and every kind keeps its size ratio to the hero; drop slivers.
- **Standing cards never cut through each other.** Two upright cards on the ground intersect exactly when their
  top-down segments cross, so solve it at placement: in priority order (landmarks, trees, then fillers) try a small
  turn, a push, a slight shrink, else drop the piece; count crossing pairs in `__check()` (must be 0). *Why:* clustered
  trees in demo 09 pierced each other's canopies (the user's note); with clustering, 9 % of cards had to be dropped and
  about a third adjusted to reach 0 crossings over 32×32 tiles.
- **Flat cards under a camera with a fixed heading:** clamp every card's yaw to about ±35° of facing the camera when you
  place it; rows "along" something (a hedge along a path, a rail along a bridge) become fanned pairs of cards, never
  one card seen edge-on. *Why:* in demo 09 cards aligned to paths read as dark lines from the edge (papercraft forbids
  edge-on pieces for the same reason).
- Check these in numbers (`__check()` can count pieces in frame and identical kinds) before the critic looks; with a
  look target, `measure.mjs --target` reads sparseness directly (`flatPct`, `edgeDensity`, `barePct`:
  `scenewright-director` `references/verify-gates.md` §8).

## 7. Seeded streams that survive edits

Principle 1 of `SKILL.md` gives each system its own RNG stream. Add two habits so a later edit does not reshuffle an
approved world:
- **New features draw from their own stream**, hashed from position or id (`hash(lot, "awning")`), never from the
  shared sequence.
- **Changing how many numbers a step draws shifts everything after it.** When a step must draw fewer numbers than
  before, make dummy draws to keep the count, and say so in a comment. *Why:* in a browser city game case study this
  kept the approved city identical while new features were added.

## 8. Things in water: a floating hull displaces the water

A boat, a floating lantern or a raft sits partly below the water level, and a water surface drawn as one plane runs
straight through it: the river shows inside the boat. A real hull displaces the water, so its inside is dry.
- Cut each hull's **waterline footprint** out of the water surface: in the water shader, `discard` fragments inside an
  oriented superellipse per hull (`|u|^2.2 + v² < 1` along the hull axis, a little inside the outer planking), or mark
  the footprint in the stencil buffer before the water pass. Keep the test at the end of the shader, after any
  derivatives, so their control flow stays uniform.
- The footprint is the hull's **waterline**, computed from the hull's own shape where it meets the water level (the
  keel line's crossing for the length, the shell's width at that height for the beam), not the gunwale beam: a
  hull narrows toward its keel, and a footprint as wide as the gunwale cuts a pale band of river away beside the
  boat. Put it a hair inside the outer planking, between the inner and outer shells. Pass centre, yaw and the
  waterline from the layout (update them if the boat moves more than a few centimetres).
- Gate it on the **effect**, not on the inputs: read the uniforms the shader actually uses (every hull's cut flag on),
  and diff two frames looking into a boat, with and without the water mesh: no pixel inside the hull may change.
  A count of "hulls passed in" stayed green in demo 11 while a comment had swallowed the line that switched the cut
  on, and a before/after pair compared by eye looked better only because the reflections differed.
- *Why:* demo 11 moored four sampans with their bottoms below the river plane; every round's critics looked at the boats
  and none noticed water inside them; the user did, after hand-over.
