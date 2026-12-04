# Sawn plank wood: the board face as a plane cutting the rings

Read this when: planks, floorboards, decking, a table top, beams or temple timber need grain that reads as sawn wood
(cathedral arches, straight stripes near the edge), not stripes from a noise function.
Owner: scenewright-materials. Related: `families-hard.md` §4 (species, knots, finishes), `noise-patterns.md` §4 (planks) and §5
(grain), `physical-values.md` (albedo), `closeup.md` §7 (fine rings at a distance).

## When to use
Any flat-sawn board seen at the scale of a hand or closer. For far planks a two-tone stripe is enough (fade by footprint).

## Principle and why
- A tree is concentric rings around the pith. A board face is a **plane at distance `d` from the trunk axis**, so the
  radius seen at a face point `across` metres from the pith line is `r = sqrt(across² + d²)`; ring `k` shows wherever
  `r = k · spacing`. Near the pith line rings are wide and curved, at the board edge they crowd into straight stripes:
  exactly what a real flat-sawn board shows, and noise stripes never do.
- The saw is never parallel to the axis: let `d` drift slowly along the length (a slope plus a gentle wobble), so the
  rings close into **cathedral arches** and open again.
- **Each plank is its own log cut**: random pith offset (often outside the board) and random `d`. Equal planks look tiled.
- Earlywood rises slowly to latewood, then drops sharply into next year's earlywood: an asymmetric profile, not a sine.

## Minimal code
```glsl
// p: (along, across) on the face in metres; id: plank index; S: ring spacing (m).
float plankLate(vec2 p, float id, float plankW, float S) {
  float pith  = (hash11(id) - 0.5) * plankW * 2.0;            // pith line, may lie off the board
  float d     = mix(0.02, 0.15, hash11(id + 3.7))             // cut depth from the axis
              + 0.03 * p.x * (hash11(id + 9.1) - 0.5)         // saw slope -> arches
              + 0.012 * fbm(vec2(p.x * 0.8, id));             // wobble of a few ring widths
  float r     = sqrt(sq(p.y - pith) + d * d) + 0.0015 * fbm(p * vec2(2.0, 30.0)); // irregular rings
  float yr    = r / S;
  float f     = fract(yr + 0.45 * noise1(yr * 0.35 + id));    // uneven year widths (wet and dry years)
  return smoothstep(0.45, 0.9, f) * (1.0 - smoothstep(0.9, 0.97, f)); // slow rise, sharp fall
}
// colour: mix(early, late, plankLate) with early/late around the species albedo; roughness +0.05 on latewood.
```
Planks: one-dimensional brick grid (`noise-patterns.md` §4). For a tileable texture, draw random widths and rescale them
so they sum exactly to the tile width.

## Knobs
- Ring spacing `S`: 1.5–6 mm (pine wide, oak and walnut tighter). Cut depth `d` range: small values give big arches.
- Arch spacing is about `S / slope`: vary the slope along the board (wobble of a few ring widths) or arches repeat evenly.
- Latewood darkness: 15–35 % below earlywood; oak albedo linear ≈ 0.38 (`#c69e80`, `physical-values.md`), beech 0.50.
- Pores and ray fleck (oak): short streaks along the grain at the latewood, `noise-patterns.md` §5.
- Knots: bend `r` around a point (`families-hard.md` §4), not a dark dot pasted on top.

## Cost
Low: one sqrt, two fbm calls per pixel; or bake once to a canvas/texture (`bake-and-shade.md`) for static boards.

## Pitfalls
- Same pith and depth on every plank: the floor reads as a printed sheet.
- Rings thinner than a pixel at distance shimmer; fade latewood contrast by `fwidth(r / S)` (`closeup.md` §7).
- End grain must show full rings (`r` = distance to the pith point), darker and more porous, not the face stripes.
- Grain direction drives anisotropy and scratches (`layered.md` §5); without it varnished wood reads as plastic.

## How to verify
Lookdev room, three rigs: at least one plank with arches and one with near-straight stripes in the same frame;
squint test (planks differ in tone by 5–10 %); orbit close: no ring shimmer; a viewer should name it "sawn board".
