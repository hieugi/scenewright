# Placing objects in a scene: no overlaps, resting on supports, composition

For any scene with many hand- or rule-placed objects: rooms, studios, set tables, streets, interiors.

From the pizza-studio demo (`demos/05-pizza-studio`), graded blind A/B: the no-skill version had "objects overlapping, a
wall through the computer desk, a lamp stand through the backdrop"; the skill version had "a light through the chair". The
no-skill version won on "nicer arrangement of objects on the table".

Contents
1. Every object has a collision footprint
2. Rest on supports: no floating, no sinking
3. No overlaps: automatic check and fix
4. Prop composition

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
