# Changelog — 09 · Paper diorama

Review rounds, newest first. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md). "The reference" is a
frame of papertrails (Shikhar, MIT), the look the critics and the measurements compared with; credits in the
[README](README.md#credits).

## Round 9b — scenewright v0.33.2 (snow, rain and petals fixed; user OK)

### Changes
- **Snow** — user: "What falls is not snowflakes but something grey like ash." Cause: the weather bits used the card
  material, whose warm contact AO darkens everything below 0.1 units of local height; every 3–6 cm flake was all "foot",
  so it turned brown-grey. Now: a dedicated unlit bit material (`look.js` `makeBitMaterial`: near white by day, a cool
  moonlit floor plus the lantern's warm pool at night, never grey), a six-armed paper flake print with a pale blue-grey
  cut edge, flakes facing the camera and spinning in their plane (billboard), 15 % of them twice the size, slower fall
  (0.3–0.52 units/s) with more sway.
- **Rain** — user: "No raindrops visible, and the water surface doesn't react when drops hit." Rain is 700 streaks drawn
  by `makeRainMaterial`: each streak is a strip 1.8 px wide on screen between its two ends (fall direction × 0.22–0.4
  units), pale blue-white, alpha 0.5–0.85, softer at the top (the old 0.012-unit cards went sub-pixel and were browned by
  the same foot AO). A splash pool (140 instanced quads, `makeSplashMaterial`): drops land ~320 per second over the frame
  area (90 in a drizzle); on river and pond water each one is an expanding ring (0.2–0.32 units, 0.8 s), on the ground
  and paths 40 % show a tiny crown of ticks (0.3 s). Spawn points come from a counter hash, so captures repeat.
- **Petals** — user: "Not petals; they look more like leaves." New cherry-petal print: a rounded fan widest near the tip
  with a small notch, a narrow claw at the base, near white with a deeper pink base and faint veins, tinted per instance
  (5 pinks and whites). Falling petals tumble over two axes so the paler back shows as they flip, drift slower
  (0.18–0.32 units/s) and sway more than leaves; petals on the water use the same print and tints. Autumn leaves keep the
  leaf print and material, for contrast.

### Review
- Dev machine (SwiftShader, 960×540): 0 page errors in all 9 captures; draw calls 25 (rain, river), 28 (snow), 40
  (spring pond with petals, ducklings and bees: +2 over round 9 for the petal and splash meshes); splashes alive in the
  frame: 66 (river), 38 (pond). Streaks read clearly in the sharp band and as faint lines in the blur; rings show on the
  river and the oasis pond. Snowflakes read as white stars, clearest at night and over darker ground; over bright snow
  by day they are subtle (white on white). Falling petals are small at the default view.
- Needs the user: the rain and petal density on the laptop, whether the snow is now clearly snow, fps in rain.

### Skill updates (scenewright v0.33.2)
- `scenewright-materials` `families-paper.md` §5: foot AO keys on local height, so any piece smaller than the AO band (snow,
  petals, rain) is darkened all over; give airborne bits their own unlit material (as for smoke).
- `scenewright-procedural` `lighting-post.md` §12 / a weather section: rain as screen-width strips between the streak's ends (a
  world-width card goes sub-pixel and vanishes); `DoubleSide`, since the strip's winding flips with its screen
  direction; splash rings on water and crowns on the ground from one pooled instanced mesh, spawned at a measured rate.
- `scenewright-director` `verify.md` §1: spawn positions from a proper hash; a plain multiply hash of consecutive indices put
  every drop on the same spot, so 60 live splashes showed as one.

### Not yet in the skills
- Petals in the air are small at the default view; a few larger near-camera petals would help.

## Round 9 (final) — scenewright v0.33.0 (rainforest and spring blossom biomes, control panel; user OK)

User (round 9, the last round): "Now we have pine, snow and desert; I want two more maps. **Tropical rainforest**: a
tropical rainforest style with rainforest trees (big trees, old giants, a ground carpet, flowers, fruit...). This map has
no houses and no street lamps. Use characteristic creatures: owls and bats at night, tropical creatures by day. There are
trails through the forest. The forest has streams but no lakes. **Spring blossom wood**: spring flowering trees such as
peach and cherry (white / pink), lots of light spring rain, young leaves, spring shrubs, butterflies (when it is not
raining), more flower bushes, spring creatures. The spring wood has houses like the pine wood, rivers and lakes like the
pine wood (with fallen petals on the rivers and lakes)... Infer the other fitting objects yourself." Added during the
round: "In this round also create a HUD to choose the biomes, day/night... Choosing a biome actually reopens the page with
the biome parameter."

### Changes
- **Fix after the user's listen ("an echo on every footstep"):** a `//` comment appended mid-line in `js/audio.js` had
  swallowed the two statements that set each sound's gain and pan, so every effect played at full, unducked level; the
  long paper tail of each step then read as an echo. `node --check` passed because the remaining line was still valid.
- **Six biomes** (`js/biomes.js`): rainforest (`jungle`) and spring (`spring`) join the field. Fixed sites: spring south-east
  of the start, rainforest east of the pine wood (two columns from the snow); every biome is at most two sites away.
  Clashing pairs get a farmland buffer (pine/desert as before, rainforest/snow and spring/desert new); `__check()` counts
  clashing borders (0). A second weight texture carries the two new weights to the ground shader (`uBiomeTex2.rg`).
- **Rainforest** (no houses, no lamps, no ponds):
  - Trees: giants (3.0 H) with buttress roots, three flat layered crowns, lianas and epiphyte flowers; broad-crowned figs
    with aerial roots; emergents with mangoes; palms; tree ferns; banana (fruit bunch, purple bud) and papaya.
  - Understory and floor: monstera, heliconia, hibiscus/orchid bushes, a carpet of grasses and ferns, mossy boulders.
  - Tiles: forest weight ×5, meadows ×0.45; a pond tile that still lands there grows over as forest; a house tile becomes
    a glade with a giant at the end of its trail.
  - Trails: narrow earthy prints with roots and leaf litter replace the roads; streams are narrow (water ±0.12 of the
    tile instead of ±0.19, wading and flow strokes follow) with mossy stones standing in them.
  - Creatures: parrots and toucans perched on the crowns by day, owls perched at night (blinking), bats looping at
    night, frogs on the floor and by the streams; big blue butterflies at flower clusters, now and then.
  - Weather and look: warm showers in 40 % of the 70 s windows (second half of a window, a visit starts dry); a pale
    green mist in the distance by day; humid green-teal shadows. Night: no lamps, the darkest night (median 0.074):
    the lantern, fireflies, owls, bats and a moonlit-mist fill.
  - Sound: jungle bird calls and an insect chirr by day, the chirr and owl hoots at night (through the governor).
- **Spring blossom wood** (cottages, rivers, ponds):
  - Trees: cherry (pink, white), peach, magnolia, young light-green trees; forsythia and azalea shrubs; tulip and daisy
    beds; meadows carry flower drifts; a blossom tree leans over each pond and stands in each yard.
  - Weather: blossom petals in the air; light drizzle in 60 % of the 50 s windows (second half); petals float on rivers
    and ponds with the current.
  - Creatures: lambs (roost at night), rabbits, songbirds perched in the blossom trees, ducklings paddling in a line
    behind a mother duck, bees over the flower clusters; butterflies when it is dry, more often than elsewhere.
  - Look: a light-green ground with rose washes, soft rose-lilac shadows. Sound: songbird chirps by day (rarer in rain).
- **Control panel** (`index.html`, `js/main.js`): a paper card at the top right, collapsible; Land buttons reload with
  `?biome=` (other params kept, start-position params dropped), Day/Night, Weather (auto + every mode), Run and views act
  live; icons are SVG paths in code; never takes focus, never passes clicks to the canvas; hidden under `?manual` unless
  `?panel=1`, `?panel=0` hides it.
- **Perched creatures** (`js/actors.js`): perch kinds sit on the tallest crowns of their tile at a share of the host's
  height, a hair in front of it, blink or turn the head now and then, and hide while the host folds or by day / night.
- **Card thickness capped** for big cards: the card-core copy's offset is a share of the unit card, so a 3 H giant showed
  a stock edge twice as thick as a common tree and its tiers read as snow-capped; the vertex shader now caps it at a
  ~1.3-unit card's.
- Empty instanced meshes (smoke, fireflies, bats, birds) are hidden, so they cost no draw call; the spring creature counts
  were trimmed (hens stay on farm and snow roads; one songbird or rabbit per spawn).
- Atlas 2048×3840 → 2048×4864 (19 rows): 35 new prints.
- New review params: `?biome=jungle|spring`, `?panel=`, `?drizzle=1`, `?weather=petals|drizzle`; `?foldtest=1` folds a tree
  tile where there is no cottage (rainforest).

### Review
- Dev machine (SwiftShader, images only): 0 page errors on every capture; 0 intersecting card pairs over 32×32 tiles
  (18.5 k pieces); 0 clashing biome borders; 0 lamps and 0 houses on rainforest tiles; the four old biomes look as in
  round 8b by day and night.
- Cost (scene pass incl. shadow map): rainforest 27–30, spring 37–38 (a pond with ducklings), old biomes 26–33; ~9–13 k
  triangles; 14 programs; + the mirror pass near water.
- `measure.mjs` (`--target` the reference, day / night): see README "Measurements" (round 9 tables). Rainforest day
  lumaP50 0.40, satMean 0.76, flat 44 %, edge density 0.075; spring day 0.61 / 0.43 / 55 % / 0.071 (paler and emptier
  ground than the target: a lighter land by design, see "Not yet"). Night medians: rainforest 0.074 (deliberately dark),
  spring 0.19, farm 0.18.
- Not checked by eye at review size: the rainforest fold sequence (the close view is too dense to read the fold; the
  pieces use the same parallel-fold shear verified in round 8b), bees and butterflies (a few px at 960×540).
- Fresh critics: not run (the coordinating session runs them). Needs the user: fps (spring pond is the busiest frame),
  the panel on the laptop and on touch, the jungle night darkness, the biome sounds' level.

### Skill updates (scenewright v0.33.0)
- `scenewright-materials` `families-paper.md` §3: card thickness must be absolute, not a share of the card: an offset defined in
  a unit card scales with the instance, so the biggest pieces get the thickest stock edge (a 3 H giant's tiers read as
  snow caps); cap it in the vertex shader by the instance height.
- `scenewright-procedural` `variants.md` §12: with more than four biomes the RGBA weight texture runs out; add a second texture
  (or pack weights) and normalise over all of them in the ground shader; clash rules become a list per biome.
- `scenewright-procedural` `scene-assembly.md` §6: a land that "has no X" (houses, ponds, lamps) needs a conversion for every tile
  the WFC can still place there (pond → forest, house → glade at the end of its trail), plus a `__check()` count of X on
  that land (must be 0), not only a low tile weight.
- `scenewright-gameplay` `creatures-ai.md` §1: perched creatures sit on a host piece (share of its height, in front of it) and
  inherit its state: hidden while the host folds; day / night kinds by flag (roost, nocturnal).
- `scenewright-procedural` `perf.md` §13: an empty instanced mesh left visible still costs a draw call; set `visible = count > 0`
  for every pooled effect (smoke, fireflies, bats, birds), which brought the spring wood from 40–41 to 37–38 calls.
- `scenewright-director` `verify.md` §1 (again): two more scripted one-line edits appended a `//` comment mid-line and swallowed the
  rest of the line ("Unexpected end of input"); `node --check` caught both before any capture. Append comments as
  `/* */` in scripted edits.
- Weather schedules that start a visit dry (showers in the second half of each window) read better on arrival and in
  review frames.

### Not yet in the skills
- Spring ground is paler and barer than the target (flat 55 %); monkeys in the rainforest were left out (no readable
  silhouette at size); waterfalls on the streams not built; the pine showers still start wet (round 8 schedule).

## Round 8b — scenewright v0.32.10 (rarer butterflies with variants, 26 % of the lamps, crossed cards fold flat, no sheep at night, hens; user OK)

### Changes
- **Butterflies** (user: "Too many butterflies; they should appear only now and then, and only at large clusters of flower
  bushes. Add variants in size and colour for variety."): a flower piece with ≥ 5 flower pieces within 0.9 units seeds a
  cluster; clusters are kept by size with no two within a tile, and only the 3 biggest in the live area qualify
  (`world.flowerClusters`). Each hosts 1–3 butterflies during a seeded 20–40 s window in a 60–100 s period, so most of the
  time none fly; they arrive by lifting off the flowers and leave by settling back and shrinking away. Wingspan 0.18–0.38 H,
  six wing tints (white, lemon, orange, sky blue, lilac, red) on one near-white print tinted per instance; the ink dots and
  body stay dark.
- **Street lamps** (user: "Too dense; reduce to 30 % of the current count. In general I want a sense of mystery when night
  falls."): a village road tile is a lamp candidate and keeps its lamp only if its hash is the lowest among candidates up to
  one tile away along the axes, and two away where the road runs through (junctions and village edges get a head start),
  so lamps stand ≥ 2–3 tiles apart. Over 48×48 tiles: **294 → 75 street lamps (26 %)**. Lamp pools
  a little smaller and dimmer (r 1.0 → 0.85), lit-window pools too (1.15 → 1.0, k 0.6 → 0.5); ambient untouched, so the gaps
  between pools stay dark. Standing decision in SCENE-BRIEF §6b. `globalThis.__allLamps = true` before load restores round
  8's lamps for comparison.
- **Trees fold flat** (user: "When a tree is folded, before it pops up, it should be a flat plane — same logic as the house;
  only when popping up does it become 4-sided (3D)."): every upright card now folds with the cottages' parallel fold
  (y' = y·cos φ, z' = z − y·sin φ). For the front card that equals the old hinge rotation; for the slotted cross card (a
  plane through the vertical slot line) it lays the cross flat too, the two cards meeting only along the slot line during
  the whole fold, as a slotted pop-up does (papercraft `mechanisms.md`, MIT). The old rotation left the cross card standing
  as a fin. Folded, the cross card's halves sit a hair above and below the front card (y += 0.012·z) so the print never
  z-fights. `?foldtest=1` also folds the nearest tree tile.
- **No sheep at night** (user: "At night there are no sheep."): sheep and chickens go in for the night: after dusk they shrink
  away like paper folding into the page and pop back up in the morning; never visible under `?night=1`. Foxes and hares
  roam at night, ducks stay on the water, camels stay (desert nights).
- **Chickens** (user: "The small chicken/bird-like creatures running on the road are too small; I can't tell whether they
  are chickens or birds."): the wild ground birds are gone; farm and snowy-village roads and lanes have white or russet hens
  in twos and threes (0.4 H) and a rooster now and then (0.46 H): plump body, fan tail (the rooster's dark sickle tail),
  red comb and wattle, yellow beak and legs; frame 1 pecks, so walking alternates the frames as a head bob. They scatter when
  he comes close (peck archetype). New atlas row 14.

### Review
- Pending fresh critics (run by the coordinating session).
- Night, `measure.mjs --profile night --target` the night reference (median 0.234, p95 0.59, corner/centre 0.24):

| Frame (t = 1.5 s) | Median (round 8) | P95 (round 8) | Corner/centre | Lamps live | Creatures visible |
|---|---|---|---|---|---|
| village road, default view | 0.159 (0.180) | 0.581 (0.740) | 0.19 (0.14) | 4 (round 8: 18 street) | — |
| farmland | 0.175 (0.224) | 0.517 (0.658) | 0.39 | 5 | 1 fox (no sheep, no chickens) |
| pine wood | 0.105 (0.141) | 0.374 (0.425) | 0.41 | 2 | 5 foxes |
| snowy hamlet | 0.143 (0.250) | 0.483 (0.717) | 0.23 | 5 | 2 hares |
| desert | 0.149 (0.150) | 0.313 (0.313) | 0.29 | 4 | 6 camels, 3 ducks |

  Every biome is darker than round 8 and below the reference median: the gaps between the fewer, smaller pools are what the
  user asked for ("a sense of mystery"); the village road's highlights now match the reference p95 (0.58 vs 0.59).
- Day, farmland vs the reference: flat area 46 % (round 8: 45), edge density 0.087 (0.090), local contrast
  0.084 (0.086), median 0.52 (0.52): unchanged within noise.
- Checks: 0 page errors, 0 card intersections over 32×32 tiles (18.1 k pieces), 24–35 draw calls (scene pass + shadow),
  ~9–12.8 k triangles, 14 programs. Butterflies in the farmland start area: 2–3 qualifying clusters, 0–3 butterflies
  visible depending on the windows.

### Skill updates (scenewright v0.32.10)
- `scenewright-procedural` `references/variants.md` §11: slotted crosses fold flat too: use the same parallel fold (an affine shear
  about the base) for every upright card; a hinge rotation leaves the cross card standing as a fin.
- `scenewright-procedural` `references/scene-assembly.md` §6: ambient life is a rare event at strong anchors (the biggest clusters,
  seeded time windows), with variants drawn from one tinted print; day creatures go in at night.
- `scenewright-lighting` `references/rigs.md` §5: mystery at night = sparse pools and dark gaps; thin light sources out with a
  blue-noise pick (lowest hash within a radius) rather than a random 30 %, so the remaining lamps are evenly spaced.
- `scenewright-procedural` `references/characters.md` §5: a flat-card creature must be readable at its on-screen size: size it in
  the ratio table and give it a distinctive silhouette (comb, wattle, tail), or the user cannot tell what it is.

### Not yet in the skills
- Rain splashes and sound, duck wakes, folded houses still blocking the walk field (unchanged from round 8).

## Round 8 — scenewright v0.32.9 (water strokes and reflections, floating bits, butterflies, pine rain and fireflies, reeds, street lamps by the roads; user notes → round 8b)

### Changes
- **River and pond print** (user: "why does the river have a dashed line in the middle? At first I thought it was a road.
  In the original, water is drawn as stylized short white strokes like small ripples, flowing along the river's
  direction"): the printed centre dashes are gone (rivers and ponds). The water shader draws sparse short cream strokes
  (small arcs, ~3 px wide, staggered so they never line up in lanes) in a frame that follows the channel in the tile's art
  space — straight N–S, a bend around the tile corner, ponds circling — advected along the flow at ~0.14 units/s
  (ponds slower). The pattern repeats 4 times per river tile (index mod 4), so a stroke crossing a tile seam keeps its
  identity whichever way the next tile is rotated; the flow direction per tile is chosen by projecting the channel on one
  world direction, which is continuous along a river (after papertrails `src/render/water.js`). Strokes thinner than a
  pixel fade instead of sparkling. Water texels keep most of their teal (the cards' foot AO no longer darkens them).
- **Drifting bits** (user: "in snow a few snowflakes drift with the current, in autumn yellow leaves"): up to 12 paper
  leaves (farmland; fewer in the pine wood) or snowflakes (snow) float on rivers and ponds near the traveller, moved by
  `world.flowAt` (the same frame as the strokes), popping in and shrinking away (`js/waterlife.js`).
- **Reflections** (user: "water reflects the hero and the creatures swimming in/on the water; reeds within the water
  reflect too"): a half-res planar mirror of the reflectable layer (all cards, cottages, the traveller, ducks) rendered from
  the camera mirrored in the water plane, sampled by the water prints with a small ripple wobble and masked to their
  teal texels. The pass runs only while open water is within ~6 tiles and refreshes every other frame in live play.
- **Butterflies** (user: "some flower bushes have a few butterflies, not every bush; along the way you now and then see
  paper butterflies fluttering"): creased two-wing paper butterflies over about 1 flower bed in 5 (day only), looping
  over their bed and now and then settling on it with slow wing beats; wingspan 0.3 hero heights.
- **Pine wood weather** (user: "now and then rain in the pine scene; at night when it is not raining, fireflies as
  floating glowing dots"): seeded showers (about 40 s in half of the 80 s windows) while the pine wood dominates;
  fireflies are now soft additive glowing dots that drift and blink (no insect drawn), not shown in the rain.
- **Reeds** (user: "along river and pond banks, now and then reed clumps; clumps within the water reflect"): reed clumps at
  the water's edge on ~45 % of river tiles and in the shallows of farmland and pine ponds; they reflect.
- **Street lamps** (user: "along the roads in scenes with houses, add more street lamps that light at night", then:
  "street lamps should stand beside the roads; I saw lamps around the houses, which is wrong"): the cottage yard lamp is
  gone; lamps stand only on the verge just outside village roads (a house within two tiles; farmland, snow, desert),
  following the bending road, one per road tile (alternating sides on straights, outside of bends, the verge opposite a
  side branch), never in yards, on the road or in water; they win the verge over fillers in the intersection solver and
  join the 12 nearest night pools. `?start=village` stands on such a road.
- New features draw from their own random stream, so older placements did not move.

### Review
- Blind regression judge (round 7 vs round 8, same shot): **round 8 better by day** ("more small lively details:
  birdhouse, lamp post, garden props") **and by night** ("clearer warm pools from street lamps along the path, small
  glowing sparkles").
- User notes as quoted above (round 7 was OK). Fresh critics: pending (coordinating session).
- Dev machine checks (960×540): no page errors in 18 captures; card intersections 0; lamps on a farmland village road at
  night: 19 visible, all on road verges (`village-night`), 0 in yards; reeds 9–30 around, 5–11 standing in water;
  floaters 7–12 near water; butterflies 8 by day.
- `measure.mjs --target` (the reference):

| Frame | P50 | sat | flat % | edge density | local contrast |
|---|---|---|---|---|---|
| target (day) | 0.504 | 0.69 | 36 | 0.100 | 0.094 |
| farm t 1.5 | 0.517 | 0.70 | 45 (r7: 46) | 0.090 (0.086) | 0.086 (0.084) |
| pine | 0.489 | 0.59 | 54 | 0.071 | 0.082 |
| snow | 0.640 | 0.25 | 41 | 0.098 | 0.111 |
| desert | 0.589 | 0.64 | 42 | 0.085 | 0.093 |

| Night (profile night) | P5 / P50 / P95 | shadow | corner/centre |
|---|---|---|---|
| target | 0.024 / 0.234 / 0.59 | #0D0B10 | 0.24 |
| farm | 0.044 / 0.224 / 0.658 | #1B0E18 | 0.32 |
| pine (clear, 15 fireflies) | 0.010 / 0.141 / 0.425 | #090415 | 0.43 |
| snow | 0.042 / 0.250 / 0.717 | #110E1F | 0.28 |
| desert | 0.034 / 0.150 / 0.314 | #120A16 | 0.29 |
| farm village road | 0.029 / 0.180 / 0.740 | #140B15 | 0.14 |

- Cost: scene pass 24–37 draw calls (a village road with lamps 36–37), ~7.9–12.9 k triangles, 14 programs; mirror pass
  11–15 calls at a quarter of the pixels when water is near, every other frame live. Flicker, still river: mean σ 0.00027
  (0.00028 with `?refl=0`; round 7 still day 0.00028).
- Needs the user: fps near water (mirror pass) and on a village road at night, how the strokes flow, the reflections,
  butterflies and fireflies at laptop resolution, the rain rhythm in the pine wood.

### Skill updates (scenewright v0.32.9)
- `scenewright-procedural` `lighting-post.md` §12: stylized water strokes in a flow frame built from the channel (straight, bend
  around the tile corner, pond circling), advected along the flow, a per-tile periodic pattern indexed mod n so strokes
  survive tile seams under any rotation, flow direction from projecting the channel on one world direction (continuous
  along a river); never a printed centre line (it reads as a road). Fade strokes thinner than a pixel.
- `scenewright-procedural` `lighting-post.md` §12: cheap reflections of what stands above the water = a half-res planar mirror of
  a reflectable layer (layers on cards, characters and lights; three filters lights by camera layers), sampled with a
  world→mirror texture matrix and masked to the water texels; gate it on water being near and refresh every other frame;
  debug with a view that shows the mirror alone (`?diag=refl`) before tuning strength (a correct but faint mirror looked
  like a missing one).
- `scenewright-procedural` `scene-assembly.md` §6: ambient life tied to anchors and kept sparse (butterflies on ~1 in 5 flower
  beds, reed clumps on ~half the river tiles), floaters that follow the same flow field as the water print.
- `scenewright-procedural` `scene-assembly.md` §6: street furniture belongs to the feature it serves: lamps stand on the road verge
  (offset by the road half-width + a margin, following the road's curve), never placed relative to houses. *Why:* the
  user read yard lamps as wrong.
- `scenewright-lighting` `rigs.md` §5: more lamps stay within the night pool budget (12 nearest with fades); count lamps on screen
  vs pools when adding street lighting.
- `scenewright-materials` `families-paper.md` §5: the cards' foot AO must not darken ground prints of water (it turned teal into
  dark green); scope contact darkening to pieces with a foot.

### Not yet in the skills
- Rain has no splash rings on water or sound; ducks leave no wakes; reflections ignore lit windows' bloom at night.

## Round 7 — scenewright v0.32.8 (flicker, lantern light, flat pop-up fold, smoke and small details; user OK)

### Changes
- **Distant flicker, found at the cause** (measured with `flicker.mjs` on a still camera and a second temporal difference
  on a slow walk):
  - the tilt-shift gather re-seeded its sample rotation every frame (`ign(fragCoord + frame)`) and so did the output
    dither; without TAA the blurred near and far bands boiled. Both are now a **static per-pixel** pattern, and the
    highlight boost of the gather is softer and clamped (a few bright taps made dotted, sparkling bokeh on far windows);
  - every folded card lay at the same height on the page (y = 0.006), so overlapping prints in the flat far third
    z-fought as the camera moved: lying pieces now stack a fraction of a millimetre apart (13 layers by piece order and
    tile parity, up to 9 mm, fading to 0 as they rise);
  - the shadow camera snapped world x/z by 14/size while a texel is 20/size, so shadow edges crawled while the camera
    followed: it now snaps to whole texels **in light space**.
- **The lantern light** (user: "flickers while walking, and its centre must be the lantern in his hand"): the hero's
  pool used slot 0 of the nearest-12 list, placed at his feet and refreshed every 8 frames. The lantern now has its own
  light, at the lantern card's **world position every frame** (pendulum swing included), with a 3D falloff that lights his
  side, the ground under the lantern and nearby cards. The 12 lamp and window pools are refreshed every 4 frames and **fade
  in and out over 0.5 s** (a source keeps its slot while it fades) instead of popping when the nearest set changes. (The
  `PointLight` in `actors.js` was never added to the scene: its `add` sat inside a comment; it is left out.)
- **Pop-up houses fold flat** (user: "folded it must be a plane; now the house just lies down"): a parallel-fold box.
  Front and back walls hinge on their bottom edges and stay parallel, the side walls and gables shear with them and the
  roof rides on top; the whole mechanism is one affine map of the upright house in the instance matrix (y' = y·cos φ,
  z' = z − y·sin φ, φ = 0 upright, π/2 folded), so folded, every face lies in the page plane printed side up (the facade,
  then the roof slopes behind it), and it rises by unfolding with the same hinge spring. Faces stack by their upright
  height (ε = 0.0055 per unit) so the flat print never z-fights. After papercraft `mechanisms.md` §4 (flat stacking) and §7
  (box fold) and papertrails `src/world/fold.js` (every flap folds flat on the page); `?foldtest=1` folds the nearest
  cottage at 3 s and raises it at 6 s for review.
- **Chimney smoke and small details** (user: "some snowy houses should have smoke; the original has small decorative
  details that make it lively"):
  - paper smoke puffs from about 65 % of snowy houses and a quarter of cottages (half after dusk): 8 puffs per chimney
    rise ~1 unit over 3.8 s, drift downwind, grow and shrink away (paper does not fade), greyer at night; a material
    without the foot contact darkening, which had turned them brown;
  - farmland: haystacks, a windmill whose sails turn (about 1 meadow in 11), wheelbarrows, wells, mailboxes by the lanes,
    washing lines and bunting that flutter; pine wood: wheelbarrows, washing lines; snowy hamlet: skis, icicles along
    the eaves, **footprints pressed into the snow** behind the traveller (fading over 7 s); desert: painted pots;
  - **fireflies** over farmland and pine at night (36, blinking, their glass-key print glows through the window mask);
  - all new kinds sit in the ratio table and the shared card batch, and in the card-intersection solver's tall set.
- Round-6 leftovers: mirrored cards flip their atlas rect instead of their scale, so the card-core strip stays on the
  lit side; pieces strung along a road follow its bend.

### Review
- Blind regression judge (round 6 vs round 7, same shot): **night: round 7 better** ("warmer, more distinct pools, a
  moodier blue-black surround, more visible motifs: laundry, flags, flowers"); **day: round 6 slightly better** ("same
  layout, slightly more printed detail and crisper card edges"). The day judgement points at the fixed-pattern blur
  and the bright-sample clamp softening the near/far bands; worth an A/B on the laptop before the next round.
- The user's notes after round 6 (laptop): (1) "distant objects flicker"; (2) "at night the light on the hero flickers
  while he moves, and it is placed wrong: its centre should be the lamp in his hand"; (3) "a house is a 3D object when it
  has popped up, but folded it must be a flat shape — the game simulates a paper pop-up; now the house just lies down";
  (4) "in the snow some houses should have smoke from the chimney; the original has small decorative details that make the
  scene look animated and lively".
- Flicker (480×270, 10 frames): still camera, day: mean per-pixel σ 0.00382 → **0.00028**; still camera, night: pixels
  with σ > 0.04: 796 → **52**, mean σ 0.00287 → 0.00019; slow walk (1/240 s steps), day: mean second temporal difference
  0.00875 → **0.00577** (far band 0.00788 → 0.00500); normal walk, night: pixels with σ > 0.08: 10 413 → 6 654 (the rest is
  real motion).
- `measure.mjs --target` (the reference), day, t = 1.5 s: farm flat 46 % / edge density 0.086 / local contrast 0.084
  (round 6: 47 / 0.084 / 0.085), pine 54 / 0.071 / 0.083, snow 42 / 0.092 / 0.106, desert 43 / 0.082 / 0.093: unchanged
  by the details at the target's pose. Night vs the night reference: farm P5 / P50 / P95 0.036 / 0.220 / 0.602, shadow
  #180D18, highlight warmth 0.098, corner/centre 0.49 (round 6: 0.027 / 0.218 / 0.588, 0.59).
- Cost: 24–30 draw calls (round 6: 21; +1 smoke, +1 fireflies, +1 footprints, the mill sails share the card batch),
  ~7.8–12.8 k triangles, 12 programs (+1 material without foot darkening). 0 intersecting card pairs over 32×32 tiles
  (18.1 k cards), 0 pine/desert borders, 0 page errors.
- Critics: pending (run by the coordinating session). Needs the user: fps at night, whether the far flicker is gone on the
  laptop GPU, the lantern light while walking, the fold, the smoke and details.

### Skill updates (scenewright v0.32.8)
- `scenewright-procedural` `references/variants.md` §11: pop-up pieces fold FLAT; a box (house) folds as a parallel-fold
  mechanism, which is one affine map in the instance matrix (y' = y·cos φ, z' = z − y·sin φ), no extra geometry; lying
  pieces stack in sub-millimetre layers so overlapping prints never share a depth. *Why:* a whole house rotated onto its
  back read as "the house just lies down" (user), and coplanar folded cards z-fought into far flicker.
- `scenewright-procedural` `references/lighting-post.md` §10: a stochastic gather (tilt-shift taps rotated by noise) must use a
  static per-pixel pattern unless TAA resolves it; re-seeding per frame boils the blur. Clamp bright taps.
- `scenewright-lighting` `references/shadows.md` §10: snap the shadow camera to texels in light space (right/up of the light),
  with the texel size of the shadow box, not a world-axis step.
- `scenewright-lighting` `references/rigs.md` §5 "Stylized night": a light the hero carries follows the prop's world position every
  frame in its own slot (never competing in a nearest-N sort); pooled lights fade in and out with hysteresis.
- `scenewright-procedural` `references/scene-assembly.md` §6: small details with a little motion (sails, cloth, smoke, fireflies,
  footprints) are what make a full frame read as lived-in; keep them in the ratio table and the shared batch.
- `scenewright-materials` `references/families-paper.md` §5: floating bits (smoke, fireflies) need a variant without the foot
  contact darkening, which turns them brown; paper smoke grows and shrinks away rather than fading.
- `scenewright-procedural` `references/threejs.md` §10: mirror batched cards by swapping the atlas rect's u, not by a negative
  scale, when the card has a shifted core copy behind it.

### Not yet in the skills
- Pine, snow and desert nights stay darker than the target's village night (fewer practicals).
- Rain still has no splash rings or sound; ducks leave no wakes; the windmill and washing lines are farmland and pine only.
- Folded houses still block walking (the walk field ignores the fold state).

## Round 6 — scenewright v0.32.7 (night critic took the demo for the reference, 7 vs 4; day 3 vs 6; user notes → round 7)

### Changes
- **Night with warm pools, not a blue filter** (round-5 night critic): a weaker, less saturated moon key (`#a4b4d4`,
  0.85 → 0.82 after a too-dark first pass at 0.62), a desaturated blue-violet ambient (sky `#4a5584`, ground
  `#1c1a30`), deep blue-violet shadow leak (0.07, 0.065, 0.13); the page darkened at night (×0.66, snow ×0.5) so the
  lavender lift is gone; the night grade barely tints (0.95, 0.96, 1.05) instead of a moonlit-blue white balance; dark
  lift toward violet. Warm pools on the paper from the **12** nearest sources (was 8): the hero's lantern (slot 0, r 0.8),
  lamp posts (r 1.0) and lit cottages (r 1.15), which now also climb the walls and cards near them (fading with height),
  skip the source itself, and are capped so walls never go white; lit windows dimmed (3.0 → 2.1) so panes don't clip.
  The frame edges fall toward ~0.1 luma at night (an extra radial falloff on top of the vignette). Per-biome snow night
  reduction relaxed (the dark page already keeps snow from glowing).
- **Real card thickness instead of a glow rim** (round-5 day critic): the pale core band drawn outside every silhouette in
  the atlas is gone; the card core is now geometry, the same silhouette shifted ~1.4 % toward the lit upper-left behind
  the card, shaded by the lights in a card-core colour darker than the lit print (0.70, 0.62, 0.47). Only a soft lit-side
  highlight inside (alpha 0.75 → 0.4) and the thin dark silhouette line remain. Still one shared instanced mesh.
- **Less regular layout:** roads and lanes wobble inside each tile (an S-curve that is zero at the tile edges and centre,
  so seams and junctions still meet; `onPath` follows the same curve); trees drift across meadows in clumps driven by a
  slow seeded field over ~3 tiles (woods and clearings run across tile borders); forest tiles hold 1–2 clumps with a
  clearing instead of an even spread; cottages sit off-centre in their lot and turn up to ~13°, yard pieces jittered.
- **Calmer ground with fibre up close:** larger, calmer mottle (two octaves instead of three), fewer and softer pigment
  specks; the ground fibre is sampled finer (×2.2) and fades with the pixel footprint (`fwidth`), so it shows at the
  close view and averages out at the default view instead of reading as noise.

### Review
- Fresh critics (coordinating session, blind sheets against the reference):
  - **Night, farmland: the critic took the demo for the reference** (confidence 0.8), wow **7 for the demo vs 4 for the
    reference**: "a strong vignette and deep shadow, the lamp and windows throw wide warm pools on the path, ground and
    facades, a clear moon-cool versus lantern-warm split, moody, with parts hidden in darkness".
  - Day, farmland: picked the reference (0.8), wow **3 vs 6**. Tells: a loose grid with empty green fields, small props
    that read as pixel sprites in the crop, trees and houses with no visible card thickness (only ground patches show a
    thin white edge), one wavy-stripe pattern on many trees, copied houses, a smooth ground, a plain edge blur.
- Blind regression judge (round 5 vs round 6): **round 6 better by day** ("no white sticker halo") **and by night**
  ("warm pools of light from the lamp, windows and path on a darker world").
- The user viewed round 5 on the laptop (OK) and asked for round 6 = the round-5 critics' candidates (night with warm
  pools instead of a blue filter, real card thickness instead of the glow rim, a less regular layout, paper fibre on
  the ground up close).
- Fresh critics: pending (run by the coordinating session).
- `measure.mjs` (see README): day farmland flat 52 → 47 %, edge density 0.072 → 0.084, local contrast 0.080 → 0.085
  (round 5 → 6). Night farmland median 0.229 → 0.218 (target 0.234), p95 0.61 → 0.59 (0.59), shadow #1D0D17 → #160C18
  (#0D0B10), highlight warmth 0.097 (0.084), corner/centre 0.59 (0.24: the lit cottages sit in the frame corners). The
  first pass (moon 0.62, ambient 0.62) put pine, snow and desert nights at a median of ~0.09; the second (0.82 / 0.88,
  snow reduction halved, page ×0.66) brought them to 0.13–0.15.
- Checked on the dev machine: no page errors, 0 invariant violations, 0 intersecting card pairs (17.9 k cards), 0
  pine/desert clashes, 21 draw calls (was 24–27), ~9.0 k triangles. Needs the user: fps at night (12-pool loop), the
  night mood, whether the card core reads as thickness.

### Skill updates (scenewright v0.32.7)
- `scenewright-lighting` `references/rigs.md` §5 "Stylized night": darken the **ground albedo** at night (×0.5–0.7) instead of
  lowering the light, so lit pools read against it; pools must climb nearby walls (height fade), skip their own source,
  and be capped so walls don't go white; check every area at night — areas without practicals need a moon/ambient floor
  (a single shared night put the village at the target median and the wilds at ~0.09).
- `scenewright-materials` `references/families-paper.md` §3: card thickness as geometry — the same silhouette shifted toward the
  lit side behind the card in a core colour darker than the lit print; never a pale band drawn round the silhouette in
  the print (round-5 critic: "reads as stickers").
- `scenewright-procedural` `references/scene-assembly.md` §6: break the tile grid at three scales — paths that wobble inside a
  tile with zero offset and slope at its edges and centre (seams stay continuous), a slow seeded field over several
  tiles for drifts and clearings, and per-lot offsets/turns for buildings.
- `scenewright-materials` `references/closeup.md` / families-paper.md §2: fade ground fibre with the pixel footprint (`fwidth`) so
  it shows up close and does not read as noise at the default view.

### Not yet in the skills
- Night corner/centre stays 0.59 when lit cottages sit in the frame corners (the target 0.24 frames its village centre);
  pine, snow and desert nights sit darker than the village night (fewer practicals).
- Mirrored cards shift their core toward the right (mirroring flips the offset); a per-instance flip of the core offset
  would keep it on the lit side.

## Round 5 — scenewright v0.32.6 (judge prefers round 5; critics day 3 vs 6, night 4 vs 6; user OK)

### Changes
- **Night rebuilt after the reference's night look** (see Review): a blue moon key (`#8fb0f0`) carries the shapes, a dark
  navy sky/ground ambient, the world fades with distance from the hero into a navy surround (world-space, 6.5–13 units,
  amount 0.85), heavier vignette, saturation 0.7, a moonlit-blue white balance, darks lifted to a near-black navy instead
  of clipping. Warm light only at the practicals: lit windows ×2 brighter, the hero's lantern a real pool (intensity
  0.3 → 1.1, range 1.6 → 2.6), and **warm pools on the paper** around lamp posts and cottages (the nearest 8 sources,
  lighting the ground and low pieces). Night exposure 1.7 → 1.55 with far less ambient (day 0.8). The snowy hamlet has
  its own night (sky −45 %, key −20 %, exposure −20 %) so snow does not glow. Lamp posts are dark wood now: the grey post
  sat so close to the glass colour that the night glow keyed on it and lit the whole post.
- **Faster walk** (user): 0.7 → 1.0 units/s (1.6 hero heights/s, ~0.63 tiles/s; reference ~0.58), stride 0.26 → 0.32
  (0.52 H), leg swing 30° → 32°: **3.1 steps/s** (was 2.7), still a calm cadence. Shift-run ×1.8 and wading ×0.5 scale
  with it.
- **Smaller flying birds** (user): a `birdFlight` entry in the ratio table, wingspan 0.3 H (was 0.55 H), V spacing scaled
  with it, a slightly quicker beat. `?flock=<s>` starts a crossing at that time (review).
- **Printed motifs instead of speckle** (critics r4): bushes, hedges and crowns carry few large motifs — veined leaves,
  three-berry clusters with a highlight, big five-petal flowers, wavy leaf rows — instead of dozens of tiny dots; rocks
  hatched; the ground's pigment specks fewer and larger; atlas anisotropy 4 → 8.
- **Cut edge** (critics r4: "a flat dark stroke"): an irregular off-white card-core band outside every silhouette, wider
  on the lit upper-left and broken by a dashed second pass (never an even halo), a thinner warm-dark line (~1 px on
  screen), a softer lit-side highlight inside.
- **Variety** (critics r4: clones): every tree variant has its own crown shape and foliage pattern (round + scallops,
  cloud of lobes, wavy rows, ragged wind-blown, poplar column); new kinds `tree4`, `tree5`, `pine4`, `bush4`; scale band
  0.82–1.22; a slight lean of 0.5–2° on standing cards; cottages vary in width (0.9–1.15), height (0.92–1.08) and chimney
  side (mirrored); denser meadows (3–4 groups and 12–17 low pieces per tile).
- **Warm contact AO** at every card's foot (stronger, browner), a narrower tilt-shift band with a quicker falloff.
- **Pine wood never touches the desert** (critics r4: cacti at the pine edge): the fixed biome ring keeps them two
  columns apart, and a random site that would border the other becomes farmland. `__check().biome.clashes` counts
  bordering pine/desert sites (0).

### Review
- Fresh critics (coordinating session, blind sheets):
  - Day, farmland vs the reference: picked the reference (0.72), wow **3 vs 6**. Tells: a regular grid layout,
    a thin white glow round the cards reading as stickers rather than card thickness, faint printed motifs, repeated
    shapes, a noisy blurry ground, an uneven blur.
  - Night, farmland vs the night reference: picked the reference (0.8), wow **4 vs 6**. Tells: the night reads as a
    flat blue filter (one cold hue, shadows included), a milky lavender ground with no deep darks, windows that glow
    but cast almost no warm pools on the ground and walls, a bright rim on cut-outs. The critic found the reference
    warmer and brighter than expected (pink-salmon lit paths, warm pools, lifted ambient), so round 5 overshot into blue.
- Blind regression judge (round 4b vs round 5, farmland): **round 5 better** ("denser, more legible printed detail,
  visible pale cut-paper edges").
- The user's notes after round 4b: "Re-balance the colours in night mode; the ambient light is still too much; look at
  the original to see how they changed night mode." "Speed up the character's movement." "The flying birds are a bit big
  next to the hero."
- **What the reference does at night** (`src/render/biomegrade.js` `NIGHT_BASE`, `src/core/config/render.js`,
  `src/render/post.js`, MIT): the night look is one table blended over every biome's day look —
  - key: a moon `#8fb0f0` at 1.05 (day: warm `#ffd29c` at 2.9), elevation 50°; fill `#3a58ac` 0.38 (day 0.95);
    hemisphere sky `#4666c8` / ground `#16285c` at 0.5 (day `#ffe9cc` / `#b98858` at 0.42), so the ambient is darker and
    blue rather than weaker;
  - a world-space fade from the focus point into the surround, `#070c2a` from 5 to 11.5 units at 0.92 (day: warm brown,
    6.5–13.5 at 0.72): the far page drops into navy;
  - post: exposure 0.92 (day 0.79), tint [0.82, 0.97, 1.2], saturation 0.74, contrast 1.1, vignette 0.34 (day 0.1),
    a navy shadow tint, green desaturated 0.45, screen-space light spill from glowing panes ×7.5 with bloom 0.3 above 1.25;
  - practicals: window glow ×9, the traveller's lantern 2.3 over 5.6 units (day 1.1); cool, weak back-light (0.12);
  - per biome: the snowy hamlet's night lowers the sky (0.36) and the moon (0.8), exposure 0.88, saturation 0.68; the
    pine wood raises its ambient so dark pine cards are not solid black.
- `measure.mjs --profile night --target` the night reference (960×540):

| Frame | lumaP5 | lumaP50 | lumaP95 | satMean | shadow colour | WARN |
|---|---|---|---|---|---|---|
| night reference | 0.024 | 0.234 | 0.59 | 0.42 | #0D0B10 | — |
| round 4, snowy night | — | 0.42 | — | — | — | — |
| round 5 farm night | 0.047 | 0.229 | 0.61 | 0.38 | #1D0D17 | 11 |
| round 5 pine night | 0.020 | 0.215 | 0.45 | 0.50 | #0C0C1B | 11 |
| round 5 snowy night | 0.017 | 0.188 | 0.38 | 0.55 | #0A091A | 10 |
| round 5 desert night | 0.071 | 0.254 | 0.42 | 0.44 | #121726 | 11 |

  Each knob was checked against its metric: the first pass (fade from 4 units, exposure 0.95) dropped the median to
  0.003–0.02 (a black frame with lit houses); fade 6.5–13 and exposure 1.55 brought it to 0.15–0.29; the shadow lift
  0.026 left darks at #000001 because the contrast pivot (0.42) pushes them below zero first — 0.037 gives #0A091A–#121726;
  the snow night factor brought the snowy median from 0.42 (round 4) to 0.19. Remaining gap: corner/centre 0.75–1.3 vs
  0.24 (our lit foreground houses sit in the corners; their frame has a dark surround all round).
- `measure.mjs --target` the reference (day):

| Frame | lumaP50 | satMean | flat % | edge density | local contrast | WARN |
|---|---|---|---|---|---|---|
| target | 0.504 | 0.69 | 36 | 0.100 | 0.094 | — |
| round 4b farm t = 1.5 s | — | 0.66 | 41 | 0.092 | 0.094 | 2 |
| round 5 farm t = 1.5 s | 0.514 | 0.71 | 52 | 0.072 | 0.080 | 7 |
| round 5 day t = 12 s | 0.550 | 0.58 | 55 | 0.055 | 0.072 | 8 |
| round 5 pine (round 4: 55 / 0.051) | 0.504 | 0.60 | 48 | 0.091 | 0.098 | 3 |
| round 5 snow | 0.614 | 0.31 | 43 | 0.102 | 0.108 | 8 |
| round 5 desert | 0.591 | 0.66 | 41 | 0.087 | 0.097 | 2 |
| round 5 close-up | 0.493 | 0.75 | 54 | 0.067 | 0.077 | 7 |

  On the farm frame the detail metrics went **down** while the prints became legible: large motifs replace dozens of tiny
  dots (fewer edge pixels), the narrower focus band blurs more of the frame, and the world under the pose changed (new
  biome ring, scale band). Edge density rewards speckle; judge legibility on crops, not by this number.
- Checks (dev machine): no page errors, 0 invariants, **0 intersecting card pairs** over 32×32 tiles (15.3 k cards),
  0 pine/desert clashes; 24–27 draw calls (scene pass incl. shadow map) + 1 post, ~9.1–9.6 k triangles, 10 programs.
  Cadence 3.1 steps/s. A flock started with `?flock=-6` is live at t = 1.5 s (`__check().life.birds` 5) but the
  smaller birds are not clearly visible at 960×540 under the tilt-shift blur: check on the laptop.
- Fresh critics: pending (run by the coordinating session). Needs the user: fps on the laptop (more pieces and a pools
  loop per fragment at night), the night mood, the walking speed.

### Skill updates (scenewright v0.32.6)
- `scenewright-lighting` `rigs.md` §5b / `units-exposure.md` §6: a stylized night is a **different light, not a dimmer day**:
  blue moon key, dark blue ambient (darker in value, not just weaker), a world-space fade to a navy surround, a heavier
  vignette, lower saturation, warm light only at practicals plus warm pools on the ground around them; keep night
  exposure close to the day's (reference ×1.16; this demo had ×2.1, which is why its night looked lit). Give
  high-albedo biomes (snow) their own night factor. *Why:* the user found round 4's night "still too much ambient".
- `scenewright-lighting` `units-exposure.md` (grade): a contrast pivot applied before a shadow lift pushes darks below zero, so the
  lift must exceed `pivot × (contrast − 1)` (0.42 × 0.1 ≈ 0.04) or shadows clip to pure black. Order: lift, then
  contrast — or size the lift for it.
- `scenewright-materials` `families-paper.md` §5 (night windows): a glow keyed on the glass colour lights any print close to it
  (a dark grey lamp post glowed whole); keep non-glass inks ≥ ~0.1 away in linear RGB, or use an explicit mask.
- `scenewright-director` `verify.md` §8: `edgeDensity` rewards speckle — legible motifs lower it; judge prints on crops.
  And capture every mode in the first pass (day and night): a night-only bug (`dt` undefined) passed the day capture
  and blocked every night frame.
- `scenewright-director` `styles.md` papercraft row: night per the reference (above); motifs few and large at card size.
- `scenewright-procedural` `variants.md` §12: incompatible biomes get a buffer biome between them (pine/desert), checked by a
  clash count in `__check()`.
- `scenewright-animation` `game-feel.md` §4: raise speed with the stride, not the cadence (1.0 u/s with a 0.52 H stride stays at
  3.1 steps/s).

### Not yet in the skills
- Round 6 candidates: night with a dark ground albedo and warm 2–4-unit pools under every window, lamp and the lantern
  instead of a uniform blue (critic); a real card-core side face instead of the glow rim; a less regular layout (offset
  rows, organic lots); paper fibre on the ground at close range.
- Night corner/centre stays high (0.75–1.3 vs 0.24): the lit foreground cottages sit in the corners; a dark surround
  needs the fade to reach the near frame edge too, or a stronger radial falloff.
- No screen-space spill around glowing panes (reference ×7.5); our pools are on the paper only.
- Cottages still share one roof colour (variety is width, height and chimney side).

## Round 4b — scenewright v0.32.5 (sizes, fewer flocks, wadeable ponds, crown cut-out; user OK)

### Changes
- **Crown cut-out** (after the user's go-ahead): card fragments inside a 0.42-unit cylinder between the camera and the
  hero's chest keep ~30 % of their pixels (screen-door, faded over the outer third, nothing near the hero itself);
  depth is kept for the lens and the shadow pass uses its own depth material, so shadows stay whole. `?sightcut=0` turns
  it off for A/B. On the scripted pond walk the traveller now shows through the pine that covered him.
- **One size table against the hero** (`RATIO` in `js/world.js`, every kind in hero heights, the traveller 0.62 units
  to the hat tip): trees 1.75–2.6 H (were 1.4–2.1), cottages 2.0 H to the ridge (were 1.7; footprint +6 % only, so the
  yard dressing still fits the tile), snowman 0.95 H (0.74), sheep 0.62 H (0.44), fox 0.52 (0.39), hare 0.4 (0.35),
  duck 0.36 (0.24), ground birds 0.26 (0.21), camel 1.3 (0.74), lamp post 1.6 (0.97), props such as benches and
  barrels 0.5 (0.39), low dressing 0.35–0.75 H. Creatures and every biome read from the same table.
- **Flocks:** one flock at a time, a crossing every 60–90 s (seeded gaps, the first after 6–20 s), 3–5 birds (were up to
  three overlapping flocks of up to 7 on 26–38 s periods).
- **Ponds are wadeable** like rivers (half speed, sink with a waterline, ripple rings, wading sound, routed at the water
  cost); oases too; the frozen pond is walked on as ice (no ripples, a quieter step). Floating ducks glide to the far
  rim when he comes within 1.6 H (gently, 0.16 units/s) and drift back to their slow arcs a few seconds after he has
  gone; bank ducks still slide in. The "in a pond" invariant is gone.
- **Sight assist sees the crowns:** with taller trees, crowns hid the traveller; the sight test now uses each tall
  piece's canopy radius and height (pieces over 1.3 H) instead of trunk discs, so the camera eases round them.
- `?lineup=1` review aid (one of each kind beside the traveller).

### Review
- The user, after round 4 on the laptop: "Creatures and snowmen need to be bigger: the character was made bigger, so
  the creatures need to grow too. In general, rebalance the main character against the objects we have." "The flying
  birds appear far too often; lower the frequency." "Ponds should be wadeable too."
- Dev machine: no page errors; 0 intersecting card pairs over 32×32 tiles (17.7 k raw cards, 15.7 k kept; round 4:
  16.6 k kept, the bigger sizes drop ~6 % more); 24–32 draw calls, ~7–8.7 k triangles, 10 programs.
- `measure.mjs --target` (the reference), farm t = 1.5 s: flat 41 % (round 4: 43), edge density 0.092 (0.085), local
  contrast 0.094 (0.089), satMean 0.66 (0.63), 2 WARN (corner/centre 1.10, focus height 0.52, as in round 4).
- Fresh critics: pending (run by the coordinating session).

### Skill updates (scenewright v0.32.5)
- `scenewright-procedural` `scene-assembly.md` §6: keep **one ratio table against the hero** for every kind (creatures, props,
  buildings, trees) and read every size from it; when the hero changes size, everything follows. Without it the hero
  was resized in round 3 and the creatures were left behind (the user's note).
- `scenewright-procedural` `camera.md` §10 (sight assist): occluders must carry the real silhouette of tall pieces (canopy radius
  and height), not their walk blockers; after trees grew to 2–2.6 H the trunk discs never registered the crowns.
- `scenewright-gameplay` `movement-collision.md` §3: ponds can be wadeable like rivers (the user preferred it); ice is a
  separate walkable surface without ripples.
- `scenewright-gameplay` `creatures-ai.md` §1: floaters on wadeable water keep a distance from the wader (glide to the far rim,
  return later) instead of fleeing; give them a slow paddle speed so it reads as calm.

### Not yet in the skills
- Packed crowns in front of a pond can still hide the traveller for ~1.5 s on the scripted pond walk: the sight assist's
  rotation range is not enough there; a dithered cut-out of crowns inside the camera→hero cylinder (`camera.md` §5) is
  the next step.
- The floating ducks' glide-away is not checked in a frame at review size (too small at the default camera).

## Round 4 — scenewright v0.32.3 (critics 3/10 vs 6–7)

### Changes
- **Four biomes** blended by position (procedural `variants.md` §12): a warped Voronoi field over the tiles (sites 10 tiles
  apart, warp ±2.6 tiles, weights `exp(-(d - dmin) / 0.9)`), with farmland at the start and a pine wood, a snowy hamlet
  and a desert one site away, so each is a short walk. Each biome has its own pieces, all printed in code:
  - **autumn farmland** (as before: round trees, pines, hedges, sheep, red-roofed cottages);
  - **pine wood** (tall firs, birches, ferns, brown mushroom clusters, woodpiles, foxes; forest tiles ×4, meadows carry trees);
  - **snowy hamlet** (snow-capped pines, snowy bushes and rocks, snowmen, sleds, snow-roofed cottages, frozen ponds, white
    hares; paper snow falls by itself here);
  - **desert with oases** (saguaro and prickly-pear cacti, palms, red mesas, dunes, scrub, adobe houses with arched
    windows, camels, oasis ponds).
  WFC soft weights per biome (`wfc.md` §6: forests, houses, ponds, meadows; connector tiles untouched). Each piece draws
  its biome by weight at its own position, so borders mix pieces instead of drawing a line. The day look (shadow leak
  colour, sky and ground light, key, exposure, grade tint) cross-fades over ~1.5 s by the weights at the traveller.
- **Paper ground** (round-3 critics: "green grass, not paper"): a cream page under torn printed sheets in the biome's
  colours, with a pale torn lip, a small drop shadow of the sheet on the page, washes and pooled pigment; sand ripples
  in the desert. Biome weights reach the ground shader through a 64×64 weight texture re-centred as he walks.
- **Water** (user decision): rivers are **wadeable** (speed ×0.5, the puppet sinks 0.055 so the page hides his shins,
  a ripple ring from each footfall and a slow ring while standing, a wading slosh through the sound governor). Click to
  walk routes with water at 8× the cost of dry ground, so a bridge within a few units wins. **Ponds block** (pond tiles,
  radius 0.3 tiles) and carry **ducks**: floating ducks in slow arcs that paddle off when he comes close, bank ducks
  that slide into the water from 2.4 hero heights, ducks drifting on some river stretches; ice ponds in the snow
  (blocked, no ducks), oasis ponds with palms in the desert.
- **Draw calls down from 48–55 to 18–27** although the kinds of piece doubled: every upright card kind now shares
  two instanced meshes (flat and slotted-cross) with a per-instance atlas rectangle and its own shadow material, every
  ground print one more; only the changed index range is uploaded each frame; empty sets cost nothing.
- **Camera** turned ~22° off the tile grid, so roads and rivers run as diagonal leading lines (round-3 critics: a centred
  straight path). Keys are screen-relative (W walks up the screen); every card is kept within ±0.6 rad of facing the
  camera; the sun turns with the camera.
- Rivers closer together (channel spacing 2.4 → 1.6 chunks) so water shows in more frames. Warmer, stronger contact
  darkening at every card's foot; the atlas grew to 2048×3072 for the new prints.
- Review aids: `?biome=farm|pine|snow|desert`, `?start=river|pond`, `?weather=auto` (default).

### Review
- User, after round 3 (checked the reference first): rivers and ponds block there, and only bridges cross; long
  rivers would make the player hunt for a bridge, so rivers are wadeable here with ripples from the feet, and ponds
  (with ducks) block. Biome variety was deferred to this round.
- Fresh critics against the reference (farmland hero frame, two focus areas): both picked the reference (0.8),
  wow **3 vs 6–7**. Tells: pieces read as faceted low-poly game assets rather than cut card; the printed detail on
  bushes and ground flowers is pixel speckle, not legible motifs; no visible pale cut edge or card thickness, only a flat
  dark stroke; identical red-roof houses and cloned conifer groups; flat, low-contrast light with small pale contact
  shadows; a sparse, evenly scattered meadow. Fixes asked for: printed motifs at higher atlas resolution with
  anisotropy, an irregular off-white cut edge instead of the dark stroke, per-instance hue/value/scale jitter and 4–6
  silhouettes per kind, warm contact AO at every base, a narrower focus band.
- Blind regression judge on the day t = 12 s pose: preferred **round 3** ("denser printed detail, stronger tilt-shift
  falloff"). The world changed under that pose (rivers, biome weights), so it is a different spot, but it is a warning
  that the new paper ground and palette did not read as an improvement there.
- `measure.mjs --target` (the reference, 960×540). Farmland is the comparable look; snow and desert differ by design
  (snow: low saturation and chroma, high edge density from the white pieces; desert: warmer, sandier shadows):

| Frame | lumaP50 | satMean | shadow (warmth) | flat % | edge density | local contrast | WARN |
|---|---|---|---|---|---|---|---|
| target | 0.504 | 0.69 | #722E0E (0.58) | 36 | 0.100 | 0.094 | — |
| farm, t = 1.5 s | 0.588 | 0.63 | #7A4404 (0.60) | 43 | 0.085 | 0.089 | 2 |
| day pose, t = 12 s | 0.583 | 0.63 | #7B3907 (0.62) | 56 | 0.066 | 0.076 | 4 |
| pine, t = 1.5 s | 0.516 | 0.64 | #604C0A (0.47) | 55 | 0.051 | 0.071 | 7 |
| snow, t = 1.5 s | 0.621 | 0.26 | #56451C (0.32) | 39 | 0.125 | 0.115 | 9 |
| desert, t = 1.5 s | 0.624 | 0.61 | #644F0B (0.47) | 51 | 0.076 | 0.084 | 3 |
| pine/desert border, t = 6 s | 0.563 | 0.62 | #6D4D0D (0.48) | 56 | 0.054 | 0.071 | 7 |
| wading, t = 1.6 s | 0.517 | 0.66 | #47440E (0.37) | 59 | 0.058 | 0.072 | 8 |
| pond, t = 2.4 s | 0.501 | 0.67 | #4A3503 (0.55) | 60 | 0.062 | 0.073 | 5 |

  Round 3 farm day t = 12 s: flat 50 %, edge 0.079, saturation 0.72 (over the target). The world changed under the
  day pose (closer rivers, biome weights), so it lands elsewhere. Snowy night (`night` profile): median luma 0.42, above
  the 0.35 gate: snow under lamps and windows stays bright, judge by eye.
- Checked on the dev machine: no page errors; 0 intersecting card pairs over 32×32 tiles (16.6 k cards); no
  invariant breaks (never inside a pond); the river crossing took 2 wading steps with rings in frame; the bank duck slid
  in (`ducks: float,float,float` by t = 3.2 s). 18–27 draw calls, ~8–10 k triangles, 10 programs.
- Needs the user: fps on the laptop (fewer calls, more pieces in frame), the feel of wading and of the ducks, how the
  biome borders read while walking, sound of the slosh.

### Skill updates (scenewright v0.32.4)
- `scenewright-procedural` `perf.md` §13 (instance pools): many kinds of flat card can share ONE instanced mesh with a per-instance
  atlas rect (`aRect`, uv = mix(rect.xy, rect.zw, uv)) and size in the instance scale; give it a matching
  `customDepthMaterial` or alpha-tested shadows sample the whole atlas; upload only the changed index range
  (`addUpdateRange`). Here 40+ kinds over four biomes went from 48–55 to 18–27 draw calls.
- `scenewright-procedural` `variants.md` §12: send biome weights to the ground shader as a small weight texture (one texel per
  tile) re-centred around the player, and let each placed piece draw its biome by weight at its own position; a border
  then mixes pieces instead of drawing a line.
- `scenewright-procedural` `wfc.md` §6: give biomes distinct tile weights strong enough to show (pine: forests ×4, meadows ×0.35)
  and add biome-specific trees inside clearings; mild weights (×2.8) still read as the neighbouring biome.
- `scenewright-gameplay` `movement-collision.md`: water as a surface, not a wall: a speed factor (×0.5), a sink depth that lets
  the page cut the legs (waterline for free), events on footfalls; route with a per-cell cost (water ×8) so bridges win
  nearby. `templates/game-core.js` `gridAStar` only takes open/closed: add an optional cost callback.
- `scenewright-gameplay` `creatures-ai.md`: floaters (slow arcs around a pond centre, flee by speeding up the arc) and bank
  creatures that commit to the water when the player comes within ~2.4 hero heights (1.6 was never reached because the
  pond blocks the player at its rim).
- `scenewright-procedural` `lighting-post.md` §12: ripple rings from footfalls as a fixed pool of instanced quads with a per-ring
  age attribute (1 draw call); make them bright enough to survive the grade (first try at 0.8 white, 0.32 units was
  invisible at 480×270).
- `scenewright-procedural` `camera.md` §11: turn a diorama camera ~20° off the tile grid so grid roads read as diagonal leading
  lines; rotate input to screen space and keep card facing relative to the camera yaw.

### Not yet in the skills
- Pine/desert sites can touch, so the pine wood shows cacti at its edge; a minimum biome-pair rule (no desert next to
  snow, pine buffered by farmland) would read more naturally.
- Rain has no splash rings or sound; weather is not saved; ducks do not leave wakes.

## Round 3 — scenewright v0.32.2 (regression judge: better than round 2)

### Changes
- **The traveller turns in 3D.** He is now a puppet of folded paper boxes (body, head, legs, arms; separate front, back,
  side and top prints; a four-sided paper cone hat on a round brim; a crossed-card lantern) whose group rotates toward the
  walking direction (heading eased at 9/s, roll into turns from the yaw rate, papertrails' traveller): walking north
  shows the backpack and hair, south the face, east and west the profile. Legs and arms swing on hinge pivots in the
  walking plane. Creatures keep the paper flip.
- **Slower, calmer walk.** 0.7 u/s = 1.4 H/s (was 0.95), stride 0.26 (was 0.16): **2.7 steps/s, was 5.9** (the legs
  churned like a marionette). Hop 3.3 % of H, legs ±30°, lean 3.5° that rocks back once on stopping, waddle 1.6°, twist
  2.2° (papertrails' player config scaled to H = 0.5). **Shift** runs ×1.8 (4.8 steps/s).
- **Smaller pop-up ring, so the fold-up is seen.** Rise radius 2.3 tiles around a centre 1 tile ahead (was 4.4 around 1.35),
  plus everything within 2.46 tiles of the traveller; fold back beyond 3.6 tiles (was 5.4). The default camera sees ~4.9
  tiles ahead and ~±2.8 to the sides, so the far third and the side margins stay flat (prints lying on the page) and rise
  in the frame as you walk (frame run `r3final/reveal`).
- **Weather** (`R`, `?weather=`): drifting paper leaves (two shapes), paper snow, thin slanted rain streaks; positions are
  pure functions of time wrapped in a box around the frame (papertrails `life.js`); rain and snow soften the key light.
- **Bird flocks:** loose V-flocks of creased-card birds (the crease is the body, its depth flaps the wings) cross every
  ~26–38 s just above the treetops, so the tilt-shift blurs them a little; they cast real shadows; fewer at night.
- **Cards never cut through each other.** Placement now resolves intersections: inside a tile, in priority order (houses >
  fences, rails, hedges > trees, lamps, signs > low pieces), a piece that would cut an accepted one tries a parallel yaw,
  other yaws, a nudge and a smaller scale, else it is dropped; across tiles the lower-priority piece of a cutting pair is
  dropped. `__check().cards`: **0 intersecting pairs** over 32×32 tiles.
- **Fix: mirrored cards were lit from behind.** Random mirroring (round 2) used a negative instance scale, which flips the
  winding, so `gl_FrontFacing` inverted and those cards (hedges, some crowns) rendered dark. The shader now multiplies the
  normal by the sign of the instance matrix determinant.
- New views and reels for review: `?view=portrait`, `?reel=turn|spin|north`.

### Review
- User feedback on round 2 (in English): 60 fps on the laptop, OK. "Fully in code and fairly OK compared with the
  original, which uses drawn assets." Issues: (1) the character has one face only: walking north should show the back,
  south the face; (2) the original walks slower, and ours moves like a puppet; (3) the original reveals within a smaller
  radius, so the paper pop-up is seen in full; (4) the original has weather and flocks of birds crossing with the
  tilt-shift; (5) the original has more varied terrain (deferred to round 4 by the user); (6) clustered trees never cut
  into each other in the original, ours do.
- Blind regression judge (round 2 vs round 3, day t = 12 s): **round 3 better** ("crisper cut-paper outlines, more visible
  printed detail; round 2 blurrier, with blobby overlapping foliage").
- Fresh critics against the reference (two focus areas): both picked the reference (0.93), wow **2 and 3 vs 7**.
  The day t = 12 s frame now lands on an open meadow without the river (the slower walk ends elsewhere), and the tells are
  about the ground and palette: a green, grass-like ground instead of cream paper, a dull olive palette, a sparse
  meadow, a centred straight path, weak contact shadows, a blocky small character in the crop. These point at round 4
  (terrain and biome variety) rather than at this round's fixes.
- `measure.mjs --target` (the reference): day t = 12 s flat 50 %, edge density 0.079, local contrast 0.079 (round 2:
  50 / 0.074 / 0.081); day t = 21 s and the close-up land elsewhere now (slower walk, an open crossroads) and show the
  flat far third: flat 61 / 67 %, edge density 0.040 / 0.050. Rain t = 12 s: flat 50 %, edge 0.075. Night: 0 WARN.
- Cost: 48–55 calls, ~10.5–11.8 k triangles, 7 programs (round 2: 55–64 calls, ~12.7 k); the weather and the flock add one
  draw call each.

### Skill updates (scenewright v0.32.3)
- `scenewright-procedural` `characters.md` §5: flat cards with the paper flip are for small creatures; a hero the player steers
  must turn in 3D (a puppet of folded boxes or cards with printed front, back and sides, heading eased toward the
  velocity, roll from the yaw rate), or walking away from the camera shows the same face. Check with a scripted
  N / E / S / W walk.
- `scenewright-procedural` `variants.md` §11: size the reveal ring from the camera's ground footprint so the rising edge sits
  inside the frame (here: rise 2.3 tiles vs ~4.9 ahead and ~±2.8 sideways visible); a ring wider than the frame hides the
  effect it exists for. Verify with a frame run while walking.
- `scenewright-procedural` `scene-assembly.md` §6 / `scenewright-materials` `families-paper.md` §3: upright cards on the ground intersect
  exactly when their top-view segments cross; resolve at placement with priorities (parallel yaw, nudge, shrink, drop
  within a tile; drop the lower-priority piece across tiles from tile-local data) and count pairs in `__check()`.
  Clustered placement needed it for 9 % of pieces and adjusted about a third.
- `scenewright-procedural` `threejs.md` §10: a negative per-instance scale (mirroring) flips the winding, and Three.js only corrects
  that per object, not per instance, so `DoubleSide` instanced cards render dark; flip the normal by the sign of the
  instance matrix determinant, or mirror UVs instead.
- `scenewright-animation` `game-feel.md` §4: in the calm style the cadence matters more than speed: 2.5–3 steps/s at ~1.4 H/s
  (stride ~0.5 H) read as strolling; 6 steps/s with a hop per step read as a marionette.

### Not yet in the skills
- Biome variety (desert, snow, pine wood...): deferred to round 4 by the user. Round 4 candidates from the critics: a cream
  paper ground with torn-edge layers instead of a green grass-like field, rivers and bridges in more frames, warmer
  orange/teal palette, paths that bend as diagonal leading lines, stronger warm contact shadows.
- Water (user decision after checking the reference, where rivers and ponds block and only bridges cross): in round 4
  rivers become **wadeable** (slower, feet sink a little with a waterline, ripple rings spreading from each footfall,
  a wading sound; click-to-walk still prefers bridges), **ponds block** and carry ducks (floating, and bank ducks that
  slide into the water when he comes close).
- Rain has no splash rings or sound; weather is not saved.

## Round 2 — scenewright v0.32.1 (critics 3–5/10 vs 6/10)

### Changes
- **Density:** groups of 4–8 different pieces around anchors on every tile (meadow 2–3 groups + 8–12 tufts and
  flowers, forest undergrowth, both edges of every road and lane, cottage yards with a lamp, bench / barrel / hive and
  flower beds); 13 new prints (round green-gold tree, second pine, two bushes, second flower bed, grass tuft, stump,
  log, bench, lamp post, hive, barrel, chimney, flat rock); per-piece tone (±8 %) and random mirroring so no two
  neighbours repeat. ~140 live tiles (reveal radius 3.3 → 4.4 tiles for the wider view).
- **Printed detail:** tiered scallop foliage (rows of scallops with an ink lip, a lit crest and leaf veins), five-petal
  flowers with ink centres, hatched wood and stone, roof ridge cap and lit shingle crests, windows with frames,
  shutters and flower boxes, a framed door with a step, a chimney on every cottage.
- **Cut edge:** the edge colours come from each print's fill (a dark line at the silhouette, a pale highlight inside
  on the lit side, a pale card-stock band peeking out on the lit side); a thin card-stock copy behind each card shows
  its thickness; MSAA 4× with alpha to coverage on the cut-outs (no stair steps).
- **Camera:** 32° down (was 48°), distance 10 (hero ≈ 11 % of the frame height), shadow box widened to ±10 m; big
  blurred pieces now sit along the bottom edge.
- **Ground:** a warm khaki page with watercolour washes (large gold and olive patches, darker pooled rims, speckle);
  ragged path edges (wobbly bands that match across tile seams); a stepped teal river with a pale bank.
- **Light and grade:** warmer shadow leak and sky, baked contact darkening at every card's foot, warm white balance,
  warm lift of the darks, vignette 0.16 (corners stay ≥ 0.9 of the centre); night exposure raised (median luma
  0.006 → 0.19 after the darker ground), lit windows and a glowing lamp post by each cottage.
- Review captures now go through `frames.mjs` (page clock); the pickup hint no longer shows under `?manual`.

### Review
- Fresh critics (coordinating session, blind sheet against the same reference, two focus areas):
  - Light and composition: **mistook the demo for the reference** (confidence 0.6), wow 5 for the demo vs 6 for the
    reference. Tells: saturation uniformly high with no hero, weak tilt-shift (mid-ground all sharp), faint contact
    shadows, props evenly scattered with no breathing room around the cottage.
  - Shapes and surfaces: picked the reference (0.8), wow 3 vs 6. Tells: one foliage pattern repeated on every tree,
    a uniform pale rim reading as a white halo, two identical house models, a smooth ground without layered sheets,
    stair steps in the enlarged crop.
  - Gap to the reference: 5 points in round 1 (3 vs 8), 1–3 points now.
- Blind regression judge (round 1 vs round 2, same shot): **round 2 better** ("denser, tilt-shift look; round 1 sparse
  with large empty areas").
- `measure.mjs --target` (the reference; 960×540, work size 540):

| Frame | lumaP50 | satMean | shadow warmth | flat % | edge density | local contrast | WARN |
|---|---|---|---|---|---|---|---|
| target | 0.504 | 0.69 | 0.58 | 36 | 0.100 | 0.094 | — |
| round 1 day t 12 / 21 | 0.66 / 0.67 | 0.50 / 0.46 | 0.73 / 0.53 | 72 / 75 | 0.050 / 0.042 | 0.063 / 0.058 | 9 / 9 |
| round 2 day t 12 / 21 | 0.46 / 0.49 | 0.79 / 0.76 | 0.71 / 0.71 | 50 / 45 | 0.074 / 0.079 | 0.081 / 0.087 | 5 / 3 |
| round 2 close-up t 9 | 0.46 | 0.80 | 0.68 | 53 | 0.068 | 0.075 | 7 |

  Each knob was checked against its metric: grade saturation 1.14 → 1.0 moved `satMean` 0.91 → 0.84 (still above the
  target: the prints themselves are saturated); the warm dark lift and a lighter leak moved `lumaP5` 0.05 → 0.15; after the
  density pass `flatPct` read 32 % at 480×270 (target 29 % at that scale) and the shadow lift then raised it to 41 %
  (lifted shadows remove edges above the detector's fixed threshold). Night (`night` profile): 0 WARN, median luma 0.19.
- Cost (dev machine, `__check().info.render`, scene pass incl. shadow map): 55–64 calls (was 31–36), ~12.7 k triangles
  (was ~1.5 k), 7 programs. fps still to be measured on the laptop.

### Skill updates (scenewright v0.32.2)
- `scenewright-director` `verify.md` §8: a metric's threshold can move with an unrelated knob (lifting shadows raised the bare
  flat share, because the edge detector's threshold is absolute); when a fix pass changes exposure or contrast,
  re-read the detail metrics before concluding that density regressed.
- `scenewright-procedural` `scene-assembly.md` §6: under a long lens at ~30°, a tile of 1.6 m needs ~20–30 pieces (4–8 per group,
  plus low tufts along every path edge) before the bare share approaches a finished paper frame's; count per tile,
  not per frame, so streaming keeps it.
- `scenewright-materials` `families-paper.md` §3: a card-stock copy behind each card shows thickness cheaply, but at more than
  ~1.5 % of the card height it reads as snow caps on round crowns; keep it ~1 %.
- `scenewright-procedural` `scene-assembly.md` §6 also: once the frame is full, variety beats count (4–6 silhouettes and prints
  per kind, parametric buildings); `scenewright-materials` `families-paper.md` §3: a pale even rim reads as a sticker halo.
- `scenewright-director` `styles.md` papercraft row: on the light profile with MSAA 4× and alpha to coverage, cut-out edges stop
  stair-stepping; without MSAA, the thin cut-edge line aliases (critic tell in round 1).

### Not yet in the skills
- Round 3 candidates from the critics: 4–6 foliage patterns and silhouettes per tree kind, parametric cottages, a
  darker and thinner card rim, a hero clearing around the cottage, a narrower sharp band with stronger near/far blur,
  layered ground sheets with small drop shadows.
- Saturation stays above the target (0.76–0.80 vs 0.69): tune the prints, not the grade.
- Water is still a static print (no drifting dashes or bank reflections).

## Round 1 — scenewright v0.31.0 (critics 3/10)

### Changes
- First build with the new skills: chunked WFC world (14 tiles, rivers as `pairs`, roads as `tree` channels, 0
  backtracks over 7 chunks), fold-up reveal with hinge springs (ripple delay 0.055 s per tile, ≤ 6 rises and ≤ 4 spawns
  per frame, 2 s refold hysteresis), paper fibre made in code, wrap + amber shadow leak by day / navy at night, frontal
  fill, prints with the cut edge drawn into the art, 14-tap tilt-shift, follow camera with a window and sight assist,
  card-puppet traveller (gait by distance walked, settle lean, lantern pendulum), sheep / birds / fox from the
  behaviour archetypes, scraps that fly to the hat with a chord-tuned chime, grain footsteps and flaps through the
  governor, felt-piano loop, save per seed.
- Self-run critique (one pass, two focus areas: shapes and surfaces; light and atmosphere) and one fixer pass:
  houses had been removed by the "keep paths clear" filter (it must only apply to scattered pieces); hedges and fences
  facing along a lane were seen edge-on as dark slivers (every card is now kept within ~35° of facing the camera;
  lanes get two short fanned hedges); denser meadow; hotter-than-wanted lantern pool and white night windows toned down.

### Review
- Fresh critics (spawned by the coordinating session after delivery, blind sheet with the reference as the look
  reference, two focus areas): both picked the reference at once, **wow 3/10 for the demo vs 8/10 for the reference**.
  Shared tells: the world is sparse (a flat field with a few big objects), the pieces carry no printed detail (no ink
  lines, scalloped foliage, flowers), edges are thin black aliased lines instead of a pale card edge, the ground is one
  flat noise, shadows olive and hard, the camera too top-down, the houses read as modelled boxes. Top fixes: 5–10× more
  small pieces in clusters along the path, printed detail inside every card, a lower camera (~25–30° elevation), a warm
  grade with warm contact shadows, a river and a ragged path edge, MSAA or TAA.
  `measure.mjs --target`: flat area 72–75 % vs 36 %, edge density 0.04–0.05 vs 0.10, local contrast 0.06 vs 0.09.
- Self-run critic (could not spawn fresh critics in this run; verdicts written before opening the keys, weaker
  evidence): shapes/surfaces wow 5, light/atmosphere wow 6. Tells: edge-on cards (fixed), bare meadow between
  clusters (flat % still ~72–75, open), roof slab without a visible ridge, ground fibre slightly felt-like at 1:1.
  Regression judge: the new build preferred in both sheets.
- Checked on the dev machine: no page errors, no walking into water, keys, click-to-walk with routing, night toggle,
  save on page hide, sound events started (51, none dropped).
- Needs the user: fps on the laptop (`?hud=1`), how calm the motion and the fold-up feel, sound level and character.

### Skill updates (scenewright v0.32.1)
- `scenewright-director` `references/verify.md` §2: critics must be fresh and spawned by the coordinating session; a builder's
  self-run critique was generous (5–6/10 vs 3/10). §8: measure against the look target from the first capture
  (flat area 72 % vs 36 %, edge density 0.05 vs 0.10 matched the critics' top tells; pass-to-pass checks showed
  nothing). §1: capture walking or played scenes with the new `scripts/frames.mjs` (page clock), not `shot.sh`.
  `references/critic-prompts.md` §7: a self-run round is followed by fresh critics before the user sees it.
- `scenewright-director` `scripts/frames.mjs` (new): frame-exact captures through `__renderAt`, scripted runs via `--query`;
  `compare-look.mjs` accepts HTTP URLs (module pages). `references/conventions.md` §3: read `renderer.info` after the
  scene pass, before post-processing.
- `scenewright-procedural` `references/wfc.md` §5: keep-clear filters apply to random scatter only, never to a tile's own content.
  `references/scene-assembly.md` §6: under a fixed-heading camera clamp card yaw to ±35° of facing it; rows along a
  feature become fanned pairs; `measure.mjs --target` reads sparseness.
- `scenewright-lighting` `references/shadows.md` §13: the two Lambert chunks to patch on r170, and warn when a replace misses.
- `scenewright-materials` `references/families-paper.md` §5: lit windows from the print's glass mask, not extra quads.
- `scenewright-gameplay` `templates/game-core.js`: creature distances are in hero heights (documented).

### Not yet in the skills
- Water is a static print (no drifting dashes or bank reflections yet); roofs need a ridge line; meadow density.
