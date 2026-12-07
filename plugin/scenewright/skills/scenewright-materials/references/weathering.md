# Damage, dirt and wear by cause

Read this when: a surface needs age: dirt, rust, moss, peeling paint, wear, wetness.

Contents
1. Two rules: cluster, and have a cause
2. Mask sources
3. Peeling paint and rust (shared damage model)
4. Dust and grime
5. Edge wear and touch wear
6. Wetness, puddles, water marks
7. Gravity streaks
8. Moss, lichen, mould
9. Fading, sun bleaching, yellowing
10. Layer order and one `wear` parameter
11. Coverage edges and haze; recipes

CPU functions: `templates/matcore.js` (`damageMasks`, `convexity`, `cavity`). GLSL: `templates/pbr-bake.js`.

---

## 1. Two rules

**Set coverage as a percentage of area**, not by guessing noise amplitude: threshold at a percentile of the field itself
(25 % moss → the 75th percentile, computed once on a 64² downsample). Sliders then move evenly and seeds do not make
coverage jump.

1. **Damage clusters; most of the surface stays clean.** Multiply every mask by
   `zone = smoothstep(0.58, 0.82, low-frequency fbm)`.
   *Why:* uniform noise reads as "pattern", not "old"; the winning steel in the moss-brick/rusted-steel demo had
   clustered damage ("most of the plate stays clean").
2. **Every kind of dirt has a cause, and the cause decides where it sits.** Answer "what caused it" before adding a
   layer:

   | Dirt | Cause | Where | Mask |
   |---|---|---|---|
   | Dust | Falls, settles where nobody wipes | Upward faces, crevices, inside corners | `normal.y`, cavity |
   | Edge wear | Knocks, rubbing | Convex edges, outside corners | convexity |
   | Hand marks, grease | Hands | Handles, table edges, buttons | touch map |
   | Streaks | Rain running down | Below damage, ledges, rivets | stretched vertically |
   | Moss | Damp and shade | Joints, ledges, upward faces, shaded side | cavity × `normal.y` × shade |
   | Fading | Sun | Sun-facing faces; covered parts keep the old colour | sun direction, occluders |
   | Efflorescence | Water carries salt out and dries | Bricks near the foot of a wall, below damp spots | low height + streaks |

## 2. Mask sources

**In a baked seamless texture:** **cavity** `blur(height, r) - height` (positive in hollows); **convexity** = negated
Laplacian `-(h_l + h_r + h_u + h_d - 4h)`; **fake AO** `1 - k·cavity`; **distance to cell edge** from the pattern
(`noise-patterns.md` §4).

**On an object (from its shape):**
- **world direction:** `normal.y` for dust and moss, `dot(normal, sun)` for fading; render-time only, so patch the shader
  (`bake-and-shade.md` §4);
- **mesh curvature** per vertex at build time (angle between neighbouring face normals) in vertex colour; cheap;
- **per-vertex AO** (procedural `threejs.md` §3) or an `aoMap`;
- **height above ground** (`p.y`) for splash dirt, efflorescence, moss at wall feet;
- **touch map:** a few hand positions with radii, broken up by fbm.

Loaded models may lack AO and curvature: compute per vertex at load, or use triplanar plus `normal.y` (`approach.md`
§5).

## 3. Peeling paint and rust

One function for every painted surface returns:
- **`zone`** (§1);
- **`chip`** (paint gone to the substrate): stretched Voronoi flakes (frequency `(20, 11)`), random radius, fbm-warped
  edges; smaller chips; wear where fbm crosses a threshold; two-direction scratches broken up by `sbreak`;
- **`stain`**: a thin oxidation halo around chips;
- **`run`**: rust **running down** from damage, fbm stretched vertically (`(120, 1)`), only below chips (§7).

**Layers at a chip**, outside in: the paint edge lifts (a ridge catching light) → a thin band of **primer** (red lead or
grey) → rust at the core; bright metal only in fresh scratches. Paint **blisters** (small round bumps) over hidden rust
before it flakes; old rust lifts in **scales**. In the materials lookdev tests, the version with primer, blisters and
scales was graded better.

Apply: `col = mix(paint, metal or rust, chip)`; roughness up at chips; AO down in crevices; height down by the paint
thickness (0.1-0.3 mm) with a small edge ridge. Changing `amt` alone gives a new drum or a wreck.

**Physical values:** paint dielectric (metalness 0); bare metal at chips metalness 1, roughness 0.3-0.5; rust a very rough
(0.8-0.95) red-brown dielectric, not "brown metal" (`physical-values.js`).

**Bands of a width in metres.** A threshold of a noise field `F` gives a front, but `smoothstep(t, t + 0.05, F)` is wide
where `F` changes slowly and a hairline where it changes fast, so a primer band or a lifted paint rim swells and
vanishes along the edge. Divide by the gradient: `e = (t − F) / max(|∇F|, g_min)` is the signed distance to the front in
the field's units (exact at the front). Then primer = `0 < e < band`, lifted rim = `e < curlWidth`, crazing in a zone
`crack` wide ahead of the topcoat front, all in millimetres. `|∇F|`: analytic, finite differences, or `fwidth(F) /
fwidth(p)` in a shader. Let `band` itself vary 0-2× along the front, so in places both coats go together.

**Rust that spreads from causes over time.** Water enters at edges, screw holes and joints, so corrosion starts there
and creeps under the paint. Field = (distance to the nearest source: edge, screw, joint) − `spread(t)` + rough noise
(two octaves), rust where it is < 0, with `spread(t) = s·(1 − exp(−k·t))` (fast at first, then slowing). Over the
front, a thin bright margin of lifted paint and a thin dark line at the boundary; blisters just ahead of it. One `t`
(or `wear`, §10) then ages the whole object consistently.
From glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies): `sculpt/lib/18_peellayer.glsl` (front
distance, varying primer band) and `wear/lib/12_rust_spread.glsl` (sources and saturating spread).

## 4. Dust and grime

- **Dust:** lighter and greyer than the surface, very rough (0.9+), kills gloss. Amount =
  `smoothstep(0.3, 0.9, normal.y) × (0.4 + 0.6·cavity) × zone_dust`; thin on upward faces, thick in crevices; wiped areas
  (the middle of a table) cleaner than edges.
- **Dark grime** (crud, soil, soot): darker, tinted by the environment; in cavities, at object bases (low `p.y`), around
  touch points.
- **Bottom-up gradient** at the foot of walls and objects: splashes, 5-30 cm high.

## 5. Edge wear and touch wear

- **Edge wear:** the coating goes first on convex edges, showing the layer beneath (paint to metal or primer, painted wood
  to wood, glaze to ceramic; bare wood edges get lighter and smoother). `edge = smoothstep(a, b, convexity + fbm·0.3)` ×
  `zone`. Worn edges are usually **glossier**, unless a porous layer is exposed. Width in metres (a few mm), not texels.
- **Touch wear:** handles, table edges, stairs: roughness down 0.1-0.3, darker or lighter by material (brass brightens,
  wood darkens with hand oil). Use the touch map.

## 6. Wetness, puddles, water marks

After Lagarde, "Water drop 3b - Physically based wet surfaces" (2013):
- **Porous** (stone, brick, concrete, fabric, raw wood): water fills the pores, so albedo × about 0.5-0.8 (more porous,
  darker) and **roughness drops**.
- **Non-porous** (metal, plastic, glaze, glass): albedo nearly unchanged; a thin film lowers roughness.
- **Puddles** in low height areas: flat normal (no normal map), roughness 0.02-0.05, mirror-like, a dark damp band at the
  edge.
- **Dried marks:** the residue collects at the pinned rim of the drop (coffee-ring effect), so a mark is a ring, not a
  disc: lighter (hard water) or darker (coffee, tannin), rougher than the surroundings, with fainter receding rings
  inside and a tide line on porous surfaces: `recipes/drying-ring-stains.md`.
- **Wet food and oil:** a liquid layer through an oil mask, maybe `clearcoat` (`families-organic.md`).

## 7. Gravity streaks

- Sources: chips, rust, rivets, window edges, ledges. Shape: fbm stretched vertically (`(120, 1)`), strong at the head,
  fading and widening downward.
- **Down is world down**, not UV down: use world `p.y` or the object's placement orientation.
- A ledge stops a streak; it restarts from the ledge's lower edge.

## 8. Moss, lichen, mould

- **Moss** needs damp and shade: `cavity × smoothstep(0.2, 0.8, normal.y) × (1 - sun_exposure) × zone`, plus more at wall
  feet. It grows from the joints onto brick faces, not the reverse.
  - **Volume:** height rises a few mm (cushions); fine grainy normal; roughness 0.8-0.95. In the moss-brick/rusted-steel
    example, moss in joints and ledges with real volume was graded "you can feel the volume of the moss".
  - **Tone varies, never one colour:** thick cushions dark at the core (near black in crevices), young tips
    yellow-green, edges and dry spots yellow-brown or grey-brown, damp spots darker and more saturated. Drive colour by
    **thickness** (moss height) and **damp** (cavity, shaded side), plus mid-scale noise for old and young patches.
    *Why:* a viewer preferred the no-skill moss in the lookdev tests but still faulted it: "the moss doesn't stand out and
    is one uniform colour; moss usually varies light and dark".
  - **Not green paint:** hue and value vary in **large world-space patches** (yellow-green to brown); fairly dark albedo;
    edges lighter at grazing angles (a thin `sheen`, like fuzz); in backlight the glow is **yellower and more saturated**
    than the front (`layered.md` §4).
    *Why:* in a later round the with-skill moss was praised for volume but still called "a bit painted".
  - Moss and rust are two cases of one rule: **every deposit varies with thickness and age** (young rust thin and
    orange, old rust dark brown and scaly; thin dust pale grey, thick dust in patches).
- **Lichen:** flat round patches, yellow-orange or grey-green, crisp edges, on sun-exposed stone.
- **Mould, damp black stains:** under ledges, around leaks, following the streaks.

## 9. Fading, sun bleaching, yellowing

- Sun-facing surfaces lose saturation and lighten; covered parts (under a strip, behind a label) keep the old colour, and
  that **crisp border** is what convinces.
- Plastics and white paint yellow with age; outdoor wood turns silver-grey.
- Fading is **slow and broad**: very low-frequency noise.

## 10. Layer order and one `wear` parameter

Order: 1. base material; 2. coating (paint, glaze, oil); 3. coating damage (chips, edge and touch wear); 4. products of
damage (rust, streaks); 5. deposits (dust, grime, moss); 6. wetness.

Each layer may change albedo, roughness, metalness, height and AO; changing colour only (dust that keeps the old gloss)
looks fake.

Expose **one `wear` 0..1** for the chain: `0` new, `0.3` in use, `0.7` old, `1` abandoned. Every layer's thresholds shift
with it, so one slider ages the whole material consistently. The reusable API takes `wear` (`SKILL.md` step 7).

## 11. Coverage edges and haze; recipes

- **A thin dark band where a coverage layer ends** (moss, lichen, snow, dust on a surface): `smoothstep(0, a, cover) ·
  (1 − smoothstep(a, b, cover))` darkens the base just outside the layer. It reads as the contact shadow of a layer with
  thickness; without it moss looks painted on.
- **Coverage by direction is not only `normal.y`:** on steep or vertical parts use "facing the main light" or a tilted up
  vector, so moss and dust do not vanish on every trunk and wall. Break the edge with world-space noise at three scales
  (frayed edge, tongues running down, bare patches).
- **Haze that lifts only the lit areas:** blend distant colour toward the fog colour with a weight scaled by the pixel's
  brightness, so shadows keep depth instead of turning into flat grey (a pure `mix(c, fog, f)` raises the black floor).
- Moss growing on swept roots and limbs, displaced, with the parallel-transport frame: `recipes/moss-on-limbs.md`.
- Water marks, coffee rings and tide lines: `recipes/drying-ring-stains.md`. Mud, paint and glaze crack networks:
  `recipes/hierarchical-cracks.md`.

